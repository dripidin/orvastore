# DESIGN.md — ORVA Store Design & Interaction Rules

## Color & Theme

- **Dashboard screens and components (`src/app/(main)/dashboard/`, `src/components/orders/`) always use the main dashboard semantic theme tokens (`bg-background`, `bg-card`, `bg-muted`, `border-border`, `text-foreground`, `text-muted-foreground`, `text-primary`), never page-scoped hex palettes or custom dark wrapper classes.**
  Why: Page-scoped hex themes fracture visual consistency across the dashboard and bypass light/dark mode and theme presets.
  <!-- 2026-12-25: "return the theme as the main theme of dashbord system" -->

## Surfaces

- **Every editable dashboard card, form panel, sheet, or control deck marks dirty state with `data-unsaved={unsavedAttr(isDirty)}` (`src/lib/ui/unsaved.ts`) so `globals.css` renders the canonical 3-point top glow (`#ff7300` at 29%, `#00e5ff` at 50%, `#ff8811` at 71%); never add per-card unsaved banners or custom border colors.**
  Why: Gives the admin one consistent, zero-layout-shift signal of unsaved edits across all dashboard pages.
  <!-- 2026-12-25: "this effect on unsaved changes apply on all of dashboard of a main effect of unsaved changes." -->

## Spacing & Layout

- **Storefront product media carousels render inside a single bordered `4:5` (`aspect-[4/5]`) card frame with mobile finger-swipe (`touch-pan-y`), never overlapping across the seam of two cards.**
  Why: Straddling two cards shrinks the product image and breaks mobile thumb-sliding ergonomics.
  <!-- 2026-12-25: "the carousel product image should be not on top of two cards it reduce size image , add responsiev sliding by mobile users when sliding with finger , it must be like 4:5 and with border of the card" -->

- **Overview decorative/3D widgets (such as `InfiniteSpiral`) use moderate container heights (`<= 320px`) balanced with adjacent grid cards.**
  Why: Oversized 3D widgets dominate the viewport and push operational metrics below the fold.
  <!-- 2026-12-25: "لا تجعله كبير عطيه مساحة معتدلة بما لا تكون كبيرة من مقايسيه في واجهة شاشة العارضة للصفحة توازن و محاذاة" -->

## Interaction & Motion

- **Never replace or hide an integrated signature interactive React component (`OrderTracker` in `src/components/affectui/xevrion-order-tracker.tsx`, React Bits `<Threads />`, `<LightRays />`, `<InfiniteSpiral />`, `<RainbowButton />`) with a static substitute during a layout redesign unless the user explicitly asks to remove or swap it.**
  Why: Signature interactive components were chosen for specific operational feedback (such as the post-push street-map parcel reveal) and must remain intact across layout passes.
  <!-- 2026-12-25: "return the ui card that was for order tracking reval after pushing order style react component" -->

- **Draggable pointer widgets (`InfiniteSpiral`, carousels, pannable maps) must defer `setPointerCapture` until pointer movement exceeds a `6px` drag threshold, and UI transitions must list explicit CSS properties (never `transition-all`).**
  Why: Calling `setPointerCapture` on `pointerdown` retargets `pointerup` away from child cards/links and swallows click navigation.
  <!-- 2026-12-25: "make when clicking on any card of this componenet goes to order page detals" -->

- **When a primary action button or header control changes role across workflow states (e.g., `إرسال للتوصيل` → `طباعة البوردورو` → `تحويل الآن`), morph it in place with `AnimatePresence` (`opacity` + subtle `scale`, `~200ms`, `ACTION_EASE_OUT`) inside a stable `min-w` slot so the header never shifts or jumps.**
  Why: Prevents layout shift and gives operators immediate, calm visual confirmation that an action succeeded and advanced the record to its next stage.
  <!-- 2026-12-26: "اوافق و بشدة و اضف هذه كأهتماماتنا في اساسيات الواجهة الأمامية /learn" -->

## Copy & Action Density

- **Admin cards and settings/gateway panels use short-form headlines (`<= 5` words), omit multi-sentence muted gray helper paragraphs, and expose at most one primary CTA per card with secondary CRUD/options grouped into compact segmented tabs or menus.**
  Why: Long gray helper copy and competing buttons slow operator decisions and make 1-click admin flows look complex.
  <!-- 2026-12-25: "reduce texts with gray , make short form texts and headline's , and keep the structure of the columns and rows style , do not appears lot of buttons that makes the interface undecides to what do as admin user" -->
