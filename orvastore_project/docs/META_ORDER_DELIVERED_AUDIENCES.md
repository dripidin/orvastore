# خطة جماهير Meta المعتمدة على جودة التسليم (`OrderDelivered`)

> تُطبَّق هذه الخطوات داخل **Meta Ads Manager -> Audiences** فور إيقاف ميزة **Conversions API with Meta (التلقائي)** في Events Manager Settings لضمان نقاء الإشارات المرسلة من خادم متجر ORVA Store فقط.

---

## 1. سبب الاعتماد على `OrderDelivered` بعد `Purchase`
- حدث `Purchase` يعلّم الخوارزمية أي زائر يضغط إرسال الطلب (بعض الطلبات قد تلغى أو لا تُسلَّم).
- حدث `OrderDelivered` يُرسل حصرياً عند تحوّل الطلبية فعلياً إلى حالة `DELIVERED` لدى شركة التوصيل للطلبات بعد قطع 2026-12-20 وبقيمة `COD` الحقيقية.
- بناء جماهير مخصّصة ومشابهة من `OrderDelivered` يوجّه المزايدة نحو مشترين جادّين يفتحون الطرد ويدفعون نقداً عند الاستلام.

---

## 2. الجماهير المطلوب إنشاؤها بالترتيب

### أ) جمهور المسلَّمين الحقيقيين (Custom Audience)
- **المصدر:** Dataset / Pixel الخاص بمتجر ORVA Store
- **الحدث (Event):** `OrderDelivered`
- **النطاق الزمني:** `30 يوماً` (لحملات الاستبعاد وإعادة الاستهداف) ونسخة `90 يوماً` (لبناء Lookalike أغنى).
- **اسم مقترح:** `CA - OrderDelivered - 90D (Verified Cash Buyers)`

### ب) الجمهور المشابه بالجزائر (Lookalike Audience — DZ)
- **مصدر البذرة:** `CA - OrderDelivered - 90D (Verified Cash Buyers)`
- **الدولة:** `Algeria (DZ)`
- **الشرائح المقترحة للاختبار:**
  1. `LAL 1% DZ - OrderDelivered` (أعلى دقة وأقل CPA لحملات TOF الباردة).
  2. `LAL 1%–2% DZ - OrderDelivered` (للتوسع بعد استقرار التكلفة).

### ج) استبعاد المكرّرين في الحملات الباردة (Exclusions)
- داخل Ad Sets الاستحواذ البارد (`Prospecting`):
  - استبعاد `Purchase (Last 30 days)`
  - استبعاد `OrderDelivered (Last 90 days)`
- والهدف: عدم صرف الميزانية على نفس الزبائن الذين طلبوا أو استلموا مؤخراً، وتغذية إعلان المجموعات الجديدة بإشارات الشراء الجاد فقط.

---

## 3. متى نبدأ التفعيل؟
1. التحقق من **Events Manager -> Pixel -> Settings -> Conversions API with Meta** أن الاتصال التلقائي موقوف (`Disconnected` / `Off`) وبقاء `Direct Integration` الخاص بالخادم فقط نشطاً.
2. وصول حجم بذرة `OrderDelivered` إلى 100+ مطابقة متاحة في الجزائر (عادة خلال 7–14 يوم تشغيل مستقر).
3. تجربة Ad Set بميزانية منفصلة (20% من الميزانية اليومية) تقارن `LAL 1% DZ - OrderDelivered` ضد Broad مع مراقبة **تكلفة الطلب المسلّم (Cost per Delivered)** في صفحة ربحية الإعلانات `/dashboard/profitability`.
