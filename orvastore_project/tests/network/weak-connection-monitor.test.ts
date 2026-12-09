import {
  __testResetConnectionMonitor,
  evaluateConnectionQuality,
  getConnectionSnapshot,
  setNetworkOverrideMode,
  subscribeConnectionSnapshot,
  trackPendingRequest,
} from "../../src/lib/network/connection-monitor";
import assert from "node:assert/strict";

async function runTests() {
  let passed = 0;

  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${String(passed).padStart(2, "0")}: ${name}`);
  }

  console.log("── Weak-Connection Monitor Unit Suite ──");

  await check("evaluateConnectionQuality returns fast for healthy 4G network", () => {
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 10,
        rttMs: 50,
        saveData: false,
        hasSlowPendingRequest: false,
        overrideMode: "auto",
      }),
      "fast",
    );
  });

  await check("evaluateConnectionQuality returns offline when !isOnline", () => {
    assert.equal(
      evaluateConnectionQuality({
        isOnline: false,
        effectiveType: "4g",
        downlinkMbps: 10,
        rttMs: 40,
        saveData: false,
        hasSlowPendingRequest: false,
      }),
      "offline",
    );
  });

  await check("evaluateConnectionQuality detects slow-2g, 2g, and 3g effectiveType", () => {
    for (const effectiveType of ["slow-2g", "2g", "3g", "3G"]) {
      assert.equal(
        evaluateConnectionQuality({
          isOnline: true,
          effectiveType,
          downlinkMbps: 5,
          rttMs: 100,
          saveData: false,
          hasSlowPendingRequest: false,
        }),
        "slow",
      );
    }
  });

  await check("evaluateConnectionQuality detects saveData, low downlink (<1.5), and high RTT (>=600)", () => {
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 5,
        rttMs: 50,
        saveData: true,
        hasSlowPendingRequest: false,
      }),
      "slow",
    );
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 1.49,
        rttMs: 50,
        saveData: false,
        hasSlowPendingRequest: false,
      }),
      "slow",
    );
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 1.5,
        rttMs: 599,
        saveData: false,
        hasSlowPendingRequest: false,
      }),
      "fast",
    );
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 5,
        rttMs: 600,
        saveData: false,
        hasSlowPendingRequest: false,
      }),
      "slow",
    );
  });

  await check("evaluateConnectionQuality detects hasSlowPendingRequest and overrideMode precedence", () => {
    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 10,
        rttMs: 40,
        saveData: false,
        hasSlowPendingRequest: true,
      }),
      "slow",
    );

    assert.equal(
      evaluateConnectionQuality({
        isOnline: true,
        effectiveType: "4g",
        downlinkMbps: 10,
        rttMs: 40,
        saveData: false,
        hasSlowPendingRequest: false,
        overrideMode: "offline",
      }),
      "offline",
    );

    assert.equal(
      evaluateConnectionQuality({
        isOnline: false,
        effectiveType: "2g",
        downlinkMbps: 0.2,
        rttMs: 1200,
        saveData: true,
        hasSlowPendingRequest: true,
        overrideMode: "fast",
      }),
      "fast",
    );
  });

  await check("trackPendingRequest ignores fast requests and triggers slow watchdog above threshold", async () => {
    __testResetConnectionMonitor();

    const notifications: string[] = [];
    const unsubscribe = subscribeConnectionSnapshot(() => {
      notifications.push(getConnectionSnapshot().quality);
    });

    try {
      const doneFast = trackPendingRequest(80);
      assert.equal(getConnectionSnapshot().pendingCount, 1);
      assert.equal(getConnectionSnapshot().quality, "fast");
      doneFast();
      doneFast(); // idempotent
      assert.equal(getConnectionSnapshot().pendingCount, 0);
      assert.equal(getConnectionSnapshot().hasSlowPendingRequest, false);

      const doneSlow = trackPendingRequest(25);
      await new Promise((resolve) => setTimeout(resolve, 45));
      assert.equal(getConnectionSnapshot().hasSlowPendingRequest, true);
      assert.equal(getConnectionSnapshot().quality, "slow");
      assert.ok(notifications.includes("slow"));

      doneSlow();
      assert.equal(getConnectionSnapshot().pendingCount, 0);
      assert.equal(getConnectionSnapshot().hasSlowPendingRequest, false);
      assert.equal(getConnectionSnapshot().quality, "fast");
    } finally {
      unsubscribe();
      __testResetConnectionMonitor();
    }
  });

  await check("overlapping slow requests keep quality slow until all settle", async () => {
    __testResetConnectionMonitor();

    const done1 = trackPendingRequest(20);
    const done2 = trackPendingRequest(20);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(getConnectionSnapshot().pendingCount, 2);
    assert.equal(getConnectionSnapshot().quality, "slow");

    done1();
    assert.equal(getConnectionSnapshot().pendingCount, 1);
    assert.equal(getConnectionSnapshot().hasSlowPendingRequest, true);
    assert.equal(getConnectionSnapshot().quality, "slow");

    done2();
    assert.equal(getConnectionSnapshot().pendingCount, 0);
    assert.equal(getConnectionSnapshot().hasSlowPendingRequest, false);
    assert.equal(getConnectionSnapshot().quality, "fast");
  });

  await check("setNetworkOverrideMode updates snapshot and notifies subscribers deterministically", () => {
    __testResetConnectionMonitor();

    let changeCount = 0;
    const unsubscribe = subscribeConnectionSnapshot(() => {
      changeCount += 1;
    });

    try {
      setNetworkOverrideMode("slow");
      assert.equal(getConnectionSnapshot().quality, "slow");
      assert.equal(getConnectionSnapshot().overrideMode, "slow");

      setNetworkOverrideMode("offline");
      assert.equal(getConnectionSnapshot().quality, "offline");
      assert.equal(getConnectionSnapshot().overrideMode, "offline");

      setNetworkOverrideMode("fast");
      assert.equal(getConnectionSnapshot().quality, "fast");
      assert.equal(getConnectionSnapshot().overrideMode, "fast");

      setNetworkOverrideMode("auto");
      assert.equal(getConnectionSnapshot().quality, "fast");
      assert.equal(getConnectionSnapshot().overrideMode, "auto");
      assert.equal(changeCount, 4);
    } finally {
      unsubscribe();
      __testResetConnectionMonitor();
    }
  });

  await check(
    "browser integration: ?__network=slow, window.__ORVA_SET_NETWORK_STATE__, online/offline, and navigator.connection",
    async () => {
      const windowListeners = new Map<string, Set<() => void>>();
      const connListeners = new Set<() => void>();

      const mockNavigator = {
        onLine: true,
        connection: {
          effectiveType: "4g",
          downlink: 12,
          rtt: 40,
          saveData: false,
          addEventListener: (_type: "change", fn: () => void) => connListeners.add(fn),
          removeEventListener: (_type: "change", fn: () => void) => connListeners.delete(fn),
        },
      };

      const mockWindow: Record<string, unknown> = {
        location: { search: "?__network=slow" },
        addEventListener: (type: string, fn: () => void) => {
          if (!windowListeners.has(type)) windowListeners.set(type, new Set());
          windowListeners.get(type)?.add(fn);
        },
        removeEventListener: (type: string, fn: () => void) => {
          windowListeners.get(type)?.delete(fn);
        },
      };

      const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
      const originalNavigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");

      Object.defineProperty(globalThis, "window", { value: mockWindow, configurable: true, writable: true });
      Object.defineProperty(globalThis, "navigator", { value: mockNavigator, configurable: true, writable: true });

      try {
        // Fresh import with query param so initializeBrowserListeners reads ?__network=slow
        const mod = await import(`../../src/lib/network/connection-monitor.ts?browser_test=${Date.now()}`);
        assert.equal(mod.getConnectionSnapshot().overrideMode, "slow");
        assert.equal(mod.getConnectionSnapshot().quality, "slow");

        const setter = mockWindow.__ORVA_SET_NETWORK_STATE__ as
          | ((m: "auto" | "slow" | "offline" | "fast") => void)
          | undefined;
        assert.equal(typeof setter, "function");

        setter?.("auto");
        assert.equal(mod.getConnectionSnapshot().quality, "fast");

        // Simulate navigator.connection drop to 2g
        mockNavigator.connection.effectiveType = "2g";
        for (const fn of connListeners) fn();
        assert.equal(mod.getConnectionSnapshot().quality, "slow");

        // Simulate browser offline event
        mockNavigator.onLine = false;
        for (const fn of windowListeners.get("offline") ?? []) fn();
        assert.equal(mod.getConnectionSnapshot().quality, "offline");

        // Recover back online + 4g
        mockNavigator.onLine = true;
        mockNavigator.connection.effectiveType = "4g";
        for (const fn of windowListeners.get("online") ?? []) fn();
        assert.equal(mod.getConnectionSnapshot().quality, "fast");
      } finally {
        if (originalWindowDescriptor) {
          Object.defineProperty(globalThis, "window", originalWindowDescriptor);
        } else {
          delete (globalThis as Record<string, unknown>).window;
        }
        if (originalNavigatorDescriptor) {
          Object.defineProperty(globalThis, "navigator", originalNavigatorDescriptor);
        } else {
          delete (globalThis as Record<string, unknown>).navigator;
        }
      }
    },
  );

  console.log(`\nAll ${passed} weak-connection monitor tests passed.`);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
