import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const dialogSrc = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/_components/abandoned-orders-session-dialog.tsx"),
  "utf8",
);
const layoutSrc = fs.readFileSync(path.join(root, "src/app/(main)/dashboard/layout.tsx"), "utf8");
const gateSrc = fs.readFileSync(path.join(root, "src/app/(main)/dashboard/_components/admin-session-gate.tsx"), "utf8");
const shellSrc = fs.readFileSync(
  path.join(root, "src/app/(main)/dashboard/orders/_components/orders-management-shell.tsx"),
  "utf8",
);

function run() {
  assert.ok(
    layoutSrc.includes("<AbandonedOrdersSessionDialog") &&
      layoutSrc.indexOf("<AdminSessionGate") < layoutSrc.indexOf("<AbandonedOrdersSessionDialog"),
    "AbandonedOrdersSessionDialog must be mounted inside AdminSessionGate in dashboard layout",
  );
  assert.ok(
    dialogSrc.includes("orva_abandoned_dialog_seen_v1") && gateSrc.includes("clearAbandonedDialogSeen"),
    "Session flag must be written on open and cleared on admin logout",
  );
  assert.ok(
    dialogSrc.includes("/api/admin/abandoned-orders/?status=abandoned") &&
      dialogSrc.includes("MAX_VISIBLE_ROWS = 5") &&
      dialogSrc.includes("/dashboard/orders/?tab=abandoned"),
    "Dialog must fetch open abandoned orders, cap rows at 5, and deep-link to ?tab=abandoned",
  );
  assert.equal(dialogSrc.includes("DialogDescription"), false, "Dialog must not include extra subtitle/description");
  assert.equal(dialogSrc.includes("transition-all"), false, "Dialog must not use transition-all");
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(dialogSrc), false, "Dialog must use semantic theme tokens only");
  assert.ok(
    shellSrc.includes('searchParams.get("tab") === "abandoned"'),
    "OrdersManagementShell must support ?tab=abandoned deep link",
  );

  console.log("ALL ABANDONED ORDERS SESSION DIALOG CHECKS PASSED!");
}

run();
