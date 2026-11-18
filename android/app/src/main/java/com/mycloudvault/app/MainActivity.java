package com.mycloudvault.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeSyncPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
