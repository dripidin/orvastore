"use client";

import { ChevronDown, HelpCircle } from "lucide-react";

import { useOrderFormStyle } from "@/components/storefront/checkout/order-form-style";

export function PackFaq({
  className = "",
  headingAr,
  align,
}: {
  className?: string;
  headingAr?: string;
  align?: "right" | "center" | "left" | null;
}) {
  const monochrome = useOrderFormStyle() === "monochrome";
  const faqs = [
    {
      q: "هل يمكنني فتح الطرد وفحصه قبل أن أدفع؟",
      a: "نعم، بكل تأكيد! نحن نعتمد سياسة المعاينة قبل الدفع (السلعة يداً بيد). يحق لك فتح الطرد والتأكد من مطابقة وسلامة جميع الأدوات المذكورة في العرض قبل تسليم أي سنتيم لموزع التوصيل.",
    },
    {
      q: "كم يستغرق وصول الطرد إلى ولايتي؟",
      a: "يصل الطرد عادةً خلال 24 إلى 48 ساعة لكافة ولايات الشمال والهضاب العليا، ومن 48 إلى 72 ساعة كأقصى تقدير للولايات الجنوبية والصحراوية.",
    },
    {
      q: "كيف يتم تأكيد طلبيتي بعد التسجيل في الموقع؟",
      a: "بمجرد الضغط على زر تأكيد الطلب، يتصل بك أحد مسؤولي خدمة الزبائن عبر رقمك المسجل لتأكيد العنوان واختيار طريقة التوصيل المفضلة لديك (إلى باب المنزل أو مكتب التوصيل القريب منك).",
    },
    {
      q: "هل الماكينات والأدوات أصلية ومضمونة؟",
      a: "نعم، جميع ماكينات وأدوات CROWN و STARCLE PRO المعروضة في متجر ORVA Store أصلية 100% ومطابقة لكافة المعايير والمواصفات الفنية المذكورة.",
    },
    {
      q: "ماذا أفعل في حالة وجود أي عيب مصنعي أو استفسار بعد الاستلام؟",
      a: "خدمة الزبائن في خدمتكم دائماً. يمكنك الاتصال بنا مباشرة على الرقم 0798282495، وسيقوم فريقنا بمتابعة استفسارك أو استبدال أي قطعة متضررة مجاناً وفوراً.",
    },
    {
      q: "هل الاستلام من مكتب التوصيل (Stop-Desk) متوفر في ولايتي؟",
      a: "نعم، خيار الاستلام من مكتب التوصيل متاح للطلب في جميع الولايات الـ 69 بسعر مخفض؛ وفي حال لم يتوفر مكتب محلي داخل بلديتك يتم إيصال الطرد عبر أقرب نقطة أو توصيل عادي دون أي رسوم إضافية على التسعيرة المختارة.",
    },
  ];

  return (
    <section
      id="pack-faq-section"
      aria-labelledby="pack-faq-heading"
      className={`py-12 border-t border-slate-200 ${className}`}
      dir="rtl"
    >
      <div className="max-w-4xl mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-3xl p-6 sm:p-10 border-2 border-slate-200 shadow-xs space-y-6">
          <div className={align ? "space-y-2" : "text-center space-y-2"}>
            <h2 id="pack-faq-heading" className="text-2xl sm:text-3xl font-black text-slate-900">
              {headingAr?.trim() || "الأسئلة الشائعة حول الطلب، المعاينة والتوصيل"}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600">كل ما تحتاج معرفته قبل تأكيد طلب باقتك من متجر أورفا</p>
          </div>

          <div
            className={
              align ? "space-y-4 divide-y divide-slate-100 pt-2" : "space-y-4 divide-y divide-slate-100 pt-2 text-right"
            }
          >
            {faqs.map((faq, index) => (
              <details key={index} className="group pt-4 [&_summary::-webkit-details-marker]:hidden" open={index === 0}>
                <summary
                  className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-lg font-bold text-slate-900 text-sm transition sm:text-base ${
                    monochrome ? "hover:text-neutral-900" : "hover:text-amber-600"
                  }`}
                >
                  <h3 className="text-sm sm:text-base font-bold">{faq.q}</h3>
                  <div
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 transition ${
                      monochrome ? "group-open:bg-neutral-200" : "group-open:bg-amber-100"
                    }`}
                  >
                    <ChevronDown
                      className={`size-4 text-slate-600 transition-transform duration-200 group-open:rotate-180 ${
                        monochrome ? "group-open:text-neutral-900" : "group-open:text-amber-700"
                      }`}
                    />
                  </div>
                </summary>
                <p className="mt-3 text-xs sm:text-sm text-slate-600 leading-relaxed pr-2">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
