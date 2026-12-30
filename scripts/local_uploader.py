#!/usr/bin/env python3
"""
CloudVault Local Direct Uploader
--------------------------------
Uploads chunks directly from your PC to the Telegram Bot API (bypassing Cloudflare
Worker 128 MB RAM limits), then commits lightweight JSON metadata to Cloudflare D1
via /api/media/complete.

Supports two modes:
  1. Local HTTP Helper Server (default, port 8765) for the CloudVault web UI:
       python scripts/local_uploader.py --server
  2. CLI Folder Upload Mode (recursive directory / hard-drive sync):
       python scripts/local_uploader.py --dir "D:\\Backups\\Videos" --drive

Install dependencies:
  pip install -r scripts/requirements.txt
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import io
import json
import mimetypes
import os
import random
import re
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests
from requests.adapters import HTTPAdapter
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS

try:
    from PIL import Image, ImageOps
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False


# ---------------------------------------------------------------------------
# Configuration & Progress State
# ---------------------------------------------------------------------------

load_dotenv()

DEFAULT_PORT = 8765
DEFAULT_CHUNK_MB = 20
MAX_CHUNK_MB = 45  # Stay safely under Telegram Bot API's 50 MB upload limit
DEFAULT_WORKERS = 3
RETRY_DELAYS = [3, 6, 12, 20]
PROGRESS_FILE = Path(os.getenv("UPLOAD_PROGRESS_FILE", "upload_progress.json"))

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp", ".heic", ".heif"}
VIDEO_EXTS = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".3gp", ".mts"}
MEDIA_EXTS = IMAGE_EXTS | VIDEO_EXTS


class ProgressStore:
    """Thread-safe JSON persistence for chunk file_ids and completed files."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._lock = threading.Lock()
        self._data: Dict[str, Any] = {"files": {}, "completed": []}
        self._load()

    def _load(self) -> None:
        if self.path.exists():
            try:
                with self.path.open("r", encoding="utf-8") as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    self._data = {
                        "files": loaded.get("files", {}),
                        "completed": loaded.get("completed", []),
                    }
            except Exception as exc:
                print(f"[warn] Could not read {self.path}: {exc}")

    def _save(self) -> None:
        tmp = self.path.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8") as f:
            json.dump(self._data, f, indent=2)
        tmp.replace(self.path)

    def get_chunks(self, fingerprint: str) -> Dict[int, Dict[str, Any]]:
        with self._lock:
            entry = self._data["files"].get(fingerprint, {})
            raw_chunks = entry.get("chunks", {})
            return {int(k): v for k, v in raw_chunks.items()}

    def save_chunk(self, fingerprint: str, chunk_meta: Dict[str, Any]) -> None:
        with self._lock:
            if fingerprint not in self._data["files"]:
                self._data["files"][fingerprint] = {"chunks": {}}
            self._data["files"][fingerprint]["chunks"][str(chunk_meta["chunk_index"])] = chunk_meta
            self._save()

    def is_completed(self, fingerprint: str) -> bool:
        with self._lock:
            return fingerprint in self._data["completed"]

    def mark_completed(self, fingerprint: str) -> None:
        with self._lock:
            if fingerprint not in self._data["completed"]:
                self._data["completed"].append(fingerprint)
            self._data["files"].pop(fingerprint, None)
            self._save()


# ---------------------------------------------------------------------------
# Telegram Direct Uploader
# ---------------------------------------------------------------------------

class TelegramDirectClient:
    def __init__(self, bot_token: str, chat_id: str) -> None:
        self.bot_token = bot_token.strip()
        self.chat_id = chat_id.strip()
        self.base_url = f"https://api.telegram.org/bot{self.bot_token}"
        self._local = threading.local()

    def _session(self) -> requests.Session:
        if not hasattr(self._local, "session"):
            session = requests.Session()
            adapter = HTTPAdapter(pool_connections=10, pool_maxsize=10)
            session.mount("https://", adapter)
            session.mount("http://", adapter)
            self._local.session = session
        return self._local.session

    def upload_document_bytes(
        self,
        data: bytes,
        filename: str,
        caption: Optional[str] = None,
        timeout: Tuple[int, int] = (20, 180),
    ) -> Dict[str, Any]:
        """Upload raw bytes to Telegram sendDocument with 429 & network backoff."""
        url = f"{self.base_url}/sendDocument"
        safe_name = re.sub(r'[/\\?%*:|"<>]', "_", filename or "chunk.bin")
        size_mb = len(data) / (1024 * 1024)
        max_attempts = len(RETRY_DELAYS) + 1

        for attempt in range(max_attempts):
            started = time.monotonic()
            try:
                print(
                    f"[tg] Posting {safe_name} ({size_mb:.2f} MB) to api.telegram.org "
                    f"(attempt {attempt + 1}/{max_attempts}, timeout={timeout[0]}s/{timeout[1]}s)...",
                    flush=True,
                )
                files = {"document": (safe_name, io.BytesIO(data), "application/octet-stream")}
                payload = {"chat_id": self.chat_id, "disable_notification": "true"}
                if caption:
                    payload["caption"] = caption

                resp = self._session().post(url, data=payload, files=files, timeout=timeout)
                elapsed = time.monotonic() - started

                if resp.status_code == 429:
                    retry_after = 5
                    try:
                        err_json = resp.json()
                        retry_after = int(err_json.get("parameters", {}).get("retry_after", 5))
                    except Exception:
                        pass
                    if attempt >= len(RETRY_DELAYS):
                        raise RuntimeError(f"Telegram 429 rate limit persisted after {attempt} retries")
                    wait_s = max(retry_after, RETRY_DELAYS[attempt]) + random.uniform(0.2, 0.8)
                    print(
                        f"[tg][429] Rate limited for {safe_name} after {elapsed:.1f}s, "
                        f"sleeping {wait_s:.1f}s (retry {attempt + 1}/{len(RETRY_DELAYS)})",
                        flush=True,
                    )
                    time.sleep(wait_s)
                    continue

                if resp.status_code >= 500:
                    body_preview = resp.text[:300]
                    if attempt >= len(RETRY_DELAYS):
                        raise RuntimeError(f"Telegram HTTP {resp.status_code}: {body_preview}")
                    wait_s = RETRY_DELAYS[attempt] + random.uniform(0.2, 0.8)
                    print(
                        f"[tg][{resp.status_code}] Telegram server error for {safe_name} after {elapsed:.1f}s: "
                        f"{body_preview} — retrying in {wait_s:.1f}s",
                        flush=True,
                    )
                    time.sleep(wait_s)
                    continue

                try:
                    res_json = resp.json()
                except Exception as json_exc:
                    raise RuntimeError(
                        f"Telegram HTTP {resp.status_code} non-JSON response: {resp.text[:300]}"
                    ) from json_exc

                if not res_json.get("ok") or not res_json.get("result"):
                    desc = res_json.get("description", f"HTTP {resp.status_code}")
                    err_code = res_json.get("error_code", resp.status_code)
                    print(f"[tg][error] Telegram API rejected {safe_name} ({err_code}): {desc}", flush=True)
                    raise RuntimeError(f"Telegram API Error ({err_code}): {desc}")

                doc = res_json["result"].get("document")
                if not doc or not doc.get("file_id"):
                    raise RuntimeError("Telegram response missing document.file_id")

                print(f"[tg] OK {safe_name} in {elapsed:.1f}s (file_id={doc['file_id'][:16]}...)", flush=True)
                return {
                    "telegram_file_id": doc["file_id"],
                    "telegram_message_id": res_json["result"].get("message_id", 0),
                    "chunk_size": doc.get("file_size") or len(data),
                }
            except (requests.RequestException, TimeoutError) as exc:
                elapsed = time.monotonic() - started
                if attempt >= len(RETRY_DELAYS):
                    print(f"[tg][fatal] Network error uploading {safe_name} after {elapsed:.1f}s: {exc}", flush=True)
                    raise RuntimeError(f"Network error uploading {safe_name}: {exc}") from exc
                wait_s = RETRY_DELAYS[attempt] + random.uniform(0.2, 0.8)
                print(f"[tg][net] {exc} after {elapsed:.1f}s — retrying {safe_name} in {wait_s:.1f}s", flush=True)
                time.sleep(wait_s)

        raise RuntimeError(f"Failed to upload {safe_name}")


# ---------------------------------------------------------------------------
# Local Thumbnail Generation (Pillow + ffmpeg)
# ---------------------------------------------------------------------------

def generate_thumbnail_base64(file_path: Path, mime_type: str) -> Optional[str]:
    """Generate a <=240px JPEG data URI for images (Pillow) or videos (ffmpeg)."""
    if mime_type.startswith("image/") and HAS_PILLOW:
        try:
            with Image.open(file_path) as img:
                img = ImageOps.exif_transpose(img)
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                img.thumbnail((240, 240))
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=68, optimize=True)
                b64 = base64.b64encode(buf.getvalue()).decode("ascii")
                return f"data:image/jpeg;base64,{b64}"
        except Exception as exc:
            print(f"[thumb] Image thumbnail failed for {file_path.name}: {exc}")
            return None

    if mime_type.startswith("video/"):
        tmp_jpg = None
        try:
            fd, tmp_name = tempfile.mkstemp(suffix=".jpg")
            os.close(fd)
            tmp_jpg = Path(tmp_name)
            cmd = [
                "ffmpeg",
                "-y",
                "-ss",
                "00:00:01",
                "-i",
                str(file_path),
                "-frames:v",
                "1",
                "-vf",
                "scale=240:-1",
                "-q:v",
                "5",
                str(tmp_jpg),
            ]
            proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
            if proc.returncode != 0 or not tmp_jpg.exists() or tmp_jpg.stat().st_size == 0:
                # Fallback to frame at 0.0s for very short clips
                cmd[3] = "00:00:00"
                proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20)
            if proc.returncode == 0 and tmp_jpg.exists() and tmp_jpg.stat().st_size > 0:
                raw = tmp_jpg.read_bytes()
                b64 = base64.b64encode(raw).decode("ascii")
                return f"data:image/jpeg;base64,{b64}"
        except FileNotFoundError:
            # ffmpeg not installed on PATH
            return None
        except Exception as exc:
            print(f"[thumb] Video thumbnail failed for {file_path.name}: {exc}")
            return None
        finally:
            if tmp_jpg and tmp_jpg.exists():
                try:
                    tmp_jpg.unlink()
                except OSError:
                    pass

    return None


# ---------------------------------------------------------------------------
# CloudVault API Client (for CLI Mode)
# ---------------------------------------------------------------------------

class CloudVaultApi:
    def __init__(self, base_url: str, app_password: str, token: Optional[str] = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.app_password = app_password
        self.token = token
        self.session = requests.Session()

    def ensure_authenticated(self) -> None:
        if self.token:
            return
        if not self.app_password:
            raise RuntimeError("APP_PASSWORD or CLOUDVAULT_TOKEN must be set in .env for CLI mode")
        resp = self.session.post(
            f"{self.base_url}/api/auth/login",
            json={"password": self.app_password},
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"Login failed ({resp.status_code}): {resp.text}")
        data = resp.json()
        self.token = data.get("token")
        if not self.token:
            raise RuntimeError("Login succeeded but no token was returned")

    def _headers(self, uploaded_by: str) -> Dict[str, str]:
        self.ensure_authenticated()
        return {
            "Authorization": f"Bearer {self.token}",
            "X-Uploaded-By": uploaded_by,
        }

    def resolve_drive_tree(self, paths: List[List[str]], root_parent_id: Optional[str], uploaded_by: str) -> Dict[str, str]:
        if not paths:
            return {}
        resp = self.session.post(
            f"{self.base_url}/api/drive/folders/resolve-tree",
            headers=self._headers(uploaded_by),
            json={
                "paths": paths,
                "root_parent_id": root_parent_id,
                "created_by": uploaded_by,
            },
            timeout=60,
        )
        resp.raise_for_status()
        return resp.json().get("folderMap", {})

    def check_duplicates_batch(
        self,
        folder_id: Optional[str],
        in_drive: bool,
        files: List[Dict[str, Any]],
        uploaded_by: str,
    ) -> set[str]:
        resp = self.session.post(
            f"{self.base_url}/api/media/check-duplicate",
            headers=self._headers(uploaded_by),
            json={
                "folder_id": folder_id,
                "in_drive": in_drive,
                "files": files,
            },
            timeout=60,
        )
        if not resp.ok:
            return set()
        return set(resp.json().get("existingKeys", []))

    def complete_media(self, payload: Dict[str, Any], uploaded_by: str) -> Dict[str, Any]:
        resp = self.session.post(
            f"{self.base_url}/api/media/complete",
            headers=self._headers(uploaded_by),
            json=payload,
            timeout=60,
        )
        if not resp.ok:
            raise RuntimeError(f"/api/media/complete failed ({resp.status_code}): {resp.text}")
        return resp.json()


# ---------------------------------------------------------------------------
# CLI Folder Uploader
# ---------------------------------------------------------------------------

def run_cli_upload(
    target_dir: Path,
    tg: TelegramDirectClient,
    api: CloudVaultApi,
    store: ProgressStore,
    chunk_mb: int,
    workers: int,
    in_drive: bool,
    root_folder_id: Optional[str],
    album_id: Optional[str],
    uploaded_by: str,
    upload_thumb: bool,
) -> None:
    if not target_dir.is_dir():
        raise RuntimeError(f"Directory does not exist: {target_dir}")

    chunk_bytes = chunk_mb * 1024 * 1024
    all_files = sorted([p for p in target_dir.rglob("*") if p.is_file()])
    print(f"[scan] Found {len(all_files)} files in {target_dir}")
    if not all_files:
        return

    folder_map: Dict[str, str] = {}
    if in_drive:
        rel_dirs = set()
        for f in all_files:
            rel_parent = f.relative_to(target_dir).parent
            if str(rel_parent) != ".":
                rel_dirs.add(tuple(rel_parent.parts))
        if rel_dirs:
            path_lists = [list(parts) for parts in sorted(rel_dirs)]
            folder_map = api.resolve_drive_tree(path_lists, root_folder_id, uploaded_by)
            print(f"[drive] Resolved {len(folder_map)} folders")

    # Group files by resolved folder_id for batch duplicate checking
    by_folder: Dict[Optional[str], List[Path]] = {}
    for f in all_files:
        if in_drive:
            rel_parent = f.relative_to(target_dir).parent
            fid = root_folder_id if str(rel_parent) == "." else folder_map.get("/".join(rel_parent.parts), root_folder_id)
        else:
            fid = None
        by_folder.setdefault(fid, []).append(f)

    existing_by_folder: Dict[Optional[str], set[str]] = {}
    for fid, group in by_folder.items():
        if in_drive:
            batch_payload = [{"file_name": p.name, "file_size": p.stat().st_size} for p in group]
            existing_by_folder[fid] = api.check_duplicates_batch(fid, True, batch_payload, uploaded_by)
        else:
            existing_by_folder[fid] = set()

    for fid, group in by_folder.items():
        dup_set = existing_by_folder.get(fid, set())
        for file_path in group:
            stat = file_path.stat()
            file_size = stat.st_size
            if file_size == 0:
                print(f"[skip] 0-byte file: {file_path.name}")
                continue

            fingerprint = f"{'drive_' + (fid or 'root') + '_' if in_drive else ''}{file_path.name}_{file_size}_{int(stat.st_mtime * 1000)}"
            if store.is_completed(fingerprint) or f"{file_path.name}::{file_size}" in dup_set:
                print(f"[skip] Already backed up: {file_path.name}")
                continue

            mime_type, _ = mimetypes.guess_type(str(file_path))
            mime_type = mime_type or "application/octet-stream"
            is_doc = 1 if (in_drive and file_path.suffix.lower() not in MEDIA_EXTS) else 0
            total_chunks = max(1, (file_size + chunk_bytes - 1) // chunk_bytes)
            existing_chunks = store.get_chunks(fingerprint)
            pending_indices = [i for i in range(total_chunks) if i not in existing_chunks]

            print(f"[upload] {file_path.name} ({file_size / (1024 * 1024):.1f} MB, {len(pending_indices)}/{total_chunks} chunks remaining, {chunk_mb} MB/chunk)")

            def upload_chunk(idx: int) -> Dict[str, Any]:
                start = idx * chunk_bytes
                length = min(chunk_bytes, file_size - start)
                with file_path.open("rb") as fh:
                    fh.seek(start)
                    buf = fh.read(length)
                part_name = f"{file_path.name}.part{idx}"
                caption = f"[CloudVault Chunk {idx + 1}/{total_chunks}] {file_path.name}"
                res = tg.upload_document_bytes(buf, part_name, caption=caption)
                meta = {
                    "chunk_index": idx,
                    "telegram_file_id": res["telegram_file_id"],
                    "telegram_message_id": res["telegram_message_id"],
                    "chunk_size": length,
                }
                store.save_chunk(fingerprint, meta)
                return meta

            if pending_indices:
                with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                    futures = {pool.submit(upload_chunk, idx): idx for idx in pending_indices}
                    for fut in concurrent.futures.as_completed(futures):
                        meta = fut.result()
                        existing_chunks[meta["chunk_index"]] = meta
                        print(f"  -> chunk {meta['chunk_index'] + 1}/{total_chunks} ok")

            thumb_b64 = generate_thumbnail_base64(file_path, mime_type)
            if upload_thumb and thumb_b64 and "," in thumb_b64:
                try:
                    raw_thumb = base64.b64decode(thumb_b64.split(",", 1)[1])
                    tg.upload_document_bytes(raw_thumb, f"{file_path.name}.thumb.jpg", caption=f"[CloudVault Thumb] {file_path.name}")
                except Exception as exc:
                    print(f"[thumb] Optional Telegram thumb archival failed: {exc}")

            sorted_chunks = [existing_chunks[i] for i in range(total_chunks)]
            complete_payload = {
                "id": str(uuid.uuid4()),
                "album_id": None if in_drive else album_id,
                "folder_id": fid if in_drive else None,
                "in_drive": 1 if in_drive else 0,
                "is_document": is_doc,
                "folder_name": None if (in_drive or album_id) else "Manual Uploads",
                "file_name": file_path.name,
                "mime_type": mime_type,
                "file_size": file_size,
                "taken_at": int(stat.st_mtime * 1000),
                "thumbnail_base64": thumb_b64,
                "uploaded_by": uploaded_by,
                "chunks": sorted_chunks,
            }
            api.complete_media(complete_payload, uploaded_by)
            store.mark_completed(fingerprint)
            print(f"[done] Committed {file_path.name} to CloudVault D1")


# ---------------------------------------------------------------------------
# Local HTTP Helper Server (localhost:8765)
# ---------------------------------------------------------------------------

def create_http_app(
    tg: Optional[TelegramDirectClient],
    store: ProgressStore,
    chunk_mb: int,
    workers: int,
) -> Flask:
    app = Flask(__name__)

    allowed_origins = [
        "https://my-cloud-vault.pages.dev",
        re.compile(r"^https://[a-z0-9-]+\.pages\.dev$"),
        re.compile(r"^http://localhost(:\d+)?$"),
        re.compile(r"^http://127\.0\.0\.1(:\d+)?$"),
        "capacitor://localhost",
    ]
    extra_origin = os.getenv("CLOUDVAULT_CORS_ORIGIN", "").strip()
    if extra_origin:
        allowed_origins.append(extra_origin)

    CORS(
        app,
        resources={r"/*": {"origins": allowed_origins}},
        allow_headers=["Content-Type", "Authorization", "X-Uploaded-By"],
        methods=["GET", "POST", "OPTIONS"],
        supports_credentials=True,
    )

    @app.get("/health")
    def health() -> Any:
        return jsonify({
            "ok": True,
            "engine": "local-direct",
            "chunk_size_mb": chunk_mb,
            "concurrency": workers,
            "telegram_configured": tg is not None,
        })

    @app.post("/upload-chunk")
    def upload_chunk_endpoint() -> Any:
        if tg is None:
            return jsonify({"error": "TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID missing in .env"}), 500

        file_storage = request.files.get("file")
        if file_storage is None:
            return jsonify({"error": "Missing multipart 'file' field"}), 400

        raw_bytes = file_storage.read()
        if not raw_bytes:
            return jsonify({"error": "Received empty 0-byte chunk"}), 400

        file_name = request.form.get("file_name") or file_storage.filename or "chunk.bin"
        chunk_index = int(request.form.get("chunk_index") or 0)
        total_chunks = int(request.form.get("total_chunks") or 1)
        fingerprint = (request.form.get("fingerprint") or "").strip()

        clean_name = re.sub(r'[/\\?%*:|"<>]', "_", file_name)
        part_name = f"{clean_name}.part{chunk_index}"
        caption = f"[CloudVault Chunk {chunk_index + 1}/{total_chunks}] {clean_name}"
        print(
            f"[http] /upload-chunk start: {clean_name} chunk {chunk_index + 1}/{total_chunks} "
            f"({len(raw_bytes) / (1024 * 1024):.2f} MB)",
            flush=True,
        )

        try:
            result = tg.upload_document_bytes(raw_bytes, part_name, caption=caption)
            meta = {
                "success": True,
                "chunk_index": chunk_index,
                "telegram_file_id": result["telegram_file_id"],
                "telegram_message_id": result["telegram_message_id"],
                "chunk_size": len(raw_bytes),
            }
            if fingerprint:
                store.save_chunk(fingerprint, {
                    "chunk_index": chunk_index,
                    "telegram_file_id": result["telegram_file_id"],
                    "telegram_message_id": result["telegram_message_id"],
                    "chunk_size": len(raw_bytes),
                })
            print(f"[http] /upload-chunk done: {clean_name} chunk {chunk_index + 1}/{total_chunks}", flush=True)
            return jsonify(meta), 200
        except Exception as exc:
            msg = str(exc) or repr(exc)
            status = 429 if "429" in msg else 502
            print(f"[http] /upload-chunk FAILED ({status}) for {part_name}: {msg}", flush=True)
            return jsonify({
                "error": msg,
                "detail": msg,
                "chunk_index": chunk_index,
                "file_name": clean_name,
            }), status

    return app


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------

def main() -> None:
    default_chunk_mb = max(1, min(int(os.getenv("LOCAL_CHUNK_MB", str(DEFAULT_CHUNK_MB))), MAX_CHUNK_MB))
    default_workers = max(1, min(int(os.getenv("LOCAL_WORKERS", str(DEFAULT_WORKERS))), 4))

    parser = argparse.ArgumentParser(description="CloudVault Local Direct Uploader")
    parser.add_argument("--server", action="store_true", help="Run local HTTP helper server (default when --dir is omitted)")
    parser.add_argument("--host", default="127.0.0.1", help="HTTP server bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"HTTP server port (default {DEFAULT_PORT})")
    parser.add_argument("--dir", type=str, help="CLI mode: upload a local folder recursively")
    parser.add_argument("--drive", action="store_true", help="CLI mode: preserve nested folder structure in Drive Files")
    parser.add_argument("--folder-id", type=str, default=None, help="CLI mode: target Drive parent folder ID")
    parser.add_argument("--album-id", type=str, default=None, help="CLI mode: target Gallery album ID")
    parser.add_argument("--chunk-mb", type=int, default=default_chunk_mb, help=f"Chunk size in MB (1-{MAX_CHUNK_MB}, default {default_chunk_mb})")
    parser.add_argument("--workers", type=int, default=default_workers, help=f"Concurrent chunk uploads (1-4, default {default_workers})")
    parser.add_argument("--uploaded-by", type=str, default=os.getenv("UPLOADED_BY", "Malachi"), help="Uploader profile name")
    parser.add_argument("--upload-thumb", action="store_true", help="CLI mode: also archive thumbnail JPEG to Telegram")

    args = parser.parse_args()
    chunk_mb = max(1, min(args.chunk_mb, MAX_CHUNK_MB))
    workers = max(1, min(args.workers, 4))

    bot_token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()
    tg = TelegramDirectClient(bot_token, chat_id) if (bot_token and chat_id) else None
    store = ProgressStore(PROGRESS_FILE)

    if args.dir:
        if tg is None:
            print("ERROR: TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must be set in .env", file=sys.stderr)
            sys.exit(1)
        cloudvault_url = os.getenv("CLOUDVAULT_URL", "https://my-cloud-vault.pages.dev").strip()
        app_password = os.getenv("APP_PASSWORD", "").strip()
        token = os.getenv("CLOUDVAULT_TOKEN", "").strip() or None
        api = CloudVaultApi(cloudvault_url, app_password, token=token)
        run_cli_upload(
            target_dir=Path(args.dir),
            tg=tg,
            api=api,
            store=store,
            chunk_mb=chunk_mb,
            workers=workers,
            in_drive=args.drive,
            root_folder_id=args.folder_id,
            album_id=args.album_id,
            uploaded_by=args.uploaded_by,
            upload_thumb=args.upload_thumb,
        )
        return

    if tg is None:
        print("[warn] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not found in .env — /upload-chunk will return 500 until configured.")
    print(f"[server] CloudVault Local Direct Helper listening on http://{args.host}:{args.port} (chunk={chunk_mb} MB, workers={workers})")
    app = create_http_app(tg, store, chunk_mb, workers)
    app.run(host=args.host, port=args.port, threaded=True)


if __name__ == "__main__":
    main()
