import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const componentSrc = fs.readFileSync(
  path.join(root, "src/components/integrations/assistant-connect-section.tsx"),
  "utf8",
);
const globalsCssSrc = fs.readFileSync(path.join(root, "src/app/globals.css"), "utf8");
const cssMarker = "/* ORVA AI Assistant Connect Cards";
const cssBlockIdx = globalsCssSrc.indexOf(cssMarker);
assert.ok(cssBlockIdx >= 0, "Expected ORVA AI Assistant Connect Cards CSS block in src/app/globals.css");
const cssBlock = globalsCssSrc.slice(cssBlockIdx);

function run() {
  // No hex color literals
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(componentSrc), false, "Component must not contain hex color literals");
  assert.equal(
    /#[0-9a-fA-F]{3,8}\b/.test(cssBlock),
    false,
    "Connect cards CSS block must not contain hex color literals",
  );

  // No "white" or "neutral-"
  assert.equal(/\bwhite\b/i.test(componentSrc), false, 'Component must not contain "white"');
  assert.equal(/\bwhite\b/i.test(cssBlock), false, 'Connect cards CSS block must not contain "white"');
  assert.equal(componentSrc.includes("neutral-"), false, 'Component must not contain "neutral-"');
  assert.equal(cssBlock.includes("neutral-"), false, 'Connect cards CSS block must not contain "neutral-"');

  // No "transition-all"
  assert.equal(componentSrc.includes("transition-all"), false, 'Component must not use "transition-all"');
  assert.equal(cssBlock.includes("transition-all"), false, 'Connect cards CSS block must not use "transition-all"');

  // No localStorage / sessionStorage
  assert.equal(/localStorage|sessionStorage/.test(componentSrc), false, "Component must not use Web Storage APIs");

  // No <form
  assert.equal(componentSrc.includes("<form"), false, "Component must not contain <form tags");

  // Both aria-labels & aria-disabled present
  assert.ok(componentSrc.includes("نسخ الرابط - Connect with ChatGPT"), "Missing Connect with ChatGPT aria-label");
  assert.ok(componentSrc.includes("نسخ الرابط - Connect with Claude"), "Missing Connect with Claude aria-label");
  assert.ok(componentSrc.includes("aria-disabled={!isReady}"), "Missing aria-disabled={!isReady}");

  // Grid RTL/LTR order, collapsed details, ready chips, and disconnect action
  assert.ok(componentSrc.includes('dir="ltr" className="mt-5 grid gap-3 sm:grid-cols-2"'), 'Grid must have dir="ltr"');
  assert.ok(componentSrc.includes('dir="rtl"'), 'Cards must have dir="rtl"');
  assert.ok(
    componentSrc.includes("<details") && componentSrc.includes("خطوات الربط"),
    "Missing collapsed <details> setup steps",
  );
  assert.ok(componentSrc.includes("ملخص الطلبات"), "Missing order summary scope chip");
  assert.ok(componentSrc.includes("المنتجات المنشورة"), "Missing published products scope chip");
  assert.ok(componentSrc.includes("أسعار التوصيل"), "Missing delivery fees scope chip");
  assert.ok(componentSrc.includes("قطع الاتصال"), "Missing disconnect button label");
  assert.ok(
    componentSrc.includes("min-h-11") && componentSrc.includes("sm:min-h-9"),
    "Missing responsive touch target sizes",
  );

  // Key CSS declarations present and not duplicated
  assert.equal(
    (globalsCssSrc.match(/@property --orva-angle/g) ?? []).length,
    1,
    "Expected exactly 1 @property --orva-angle",
  );
  assert.equal(
    (globalsCssSrc.match(/@keyframes orva-ray-spin/g) ?? []).length,
    1,
    "Expected exactly 1 @keyframes orva-ray-spin",
  );
  assert.ok(cssBlock.includes("var(--ring)"), "Ray must use var(--ring)");
  assert.ok(cssBlock.includes(".orva-logo"), "Missing .orva-logo mask class");
  assert.ok(cssBlock.includes(".orva-ray-card"), "Missing .orva-ray-card class");
  assert.ok(cssBlock.includes("prefers-reduced-motion: reduce"), "Missing reduced-motion CSS rule");

  console.log("ALL ASSISTANT CONNECT SECTION TOKEN & A11Y CHECKS PASSED!");
}

run();
