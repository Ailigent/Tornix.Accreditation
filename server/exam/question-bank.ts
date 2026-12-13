// Curated fallback question bank (Arabic). Lives on the server only: the
// correct answers must never ship to the browser.

export interface BankQuestion {
  id: number;
  type: 'multiple-choice' | 'scenario' | 'evm' | 'visual' | 'management';
  category: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
}

// --- Dynamic Bank (20 Deep Questions: 25% Theory, 75% Tornix Scenarios) ---
export const FULL_BANK: BankQuestion[] = [
  // --- Category: PM Theory (5 Questions - 25%) ---
  {
    id: 1,
    type: 'multiple-choice',
    category: 'Global PM Standards',
    question: "إلى أي مدى تؤثر مرحلة 'التخطيط' على المسار الحرج للمشروع، وما هو الإجراء الأهم عند اكتشاف تعارض في المخطط الزمني؟",
    options: ["تجاهل التعارض والتركيز على التنفيذ", "تحليل المسار الحرج (Critical Path) وتقييم أثر الأنشطة المتداخلة", "إلغاء المشروع فوراً", "تغيير مدير المشروع"],
    correctAnswer: 1,
    explanation: "تحليل المسار الحرج هو العصب الأساسي في تخطيط الجدولة الزمنية لضمان عدم تأخر التسليم النهائي."
  },
  {
    id: 2,
    type: 'scenario',
    category: 'Global PM Standards',
    question: "عند ظهور خطر مفاجئ ذو أثر تدميري ولكن احتمالية حدوثه منخفضة، أي استراتيجية رد فعل تعتبر الأمثل في المعايير العالمية؟",
    options: [
      "تجاهل الخطر تماماً",
      "نقل الخطر (Transfer) عبر التأمين أو طرف ثالث",
      "إيقاف كافة أعمال الموقع",
      "القبول السلبي والانتظار"
    ],
    correctAnswer: 1,
    explanation: "نقل الخطر هو استراتيجية فعالة للمخاطر التي لا يمكن للمؤسسة تحمل أثرها المالي أو التشغيلي."
  },
  {
    id: 3,
    type: 'multiple-choice',
    category: 'Global PM Standards',
    question: "ما هو الهدف الجوهري من 'Daily Sync' أو الاجتماع اليومي في بيئات العمل الرشيقة؟",
    options: ["توبيخ الموظفين المتأخرين", "تحديد معوقات العمل (Roadblocks) وضمان اتساق الفريق", "تقديم تقارير مالية مفصلة", "إعادة بناء العقد بالكامل"],
    correctAnswer: 1,
    explanation: "الاجتماع اليومي يركز على التدفق والمزامنة وليس على التقارير الرسمية الطويلة."
  },
  {
    id: 4,
    type: 'scenario',
    category: 'Global PM Standards',
    question: "ظهر أن نطاق المشروع (Scope) بدأ يتوسع بطلبات جانبية صغيرة من العميل دون ميزانية إضافية. كيف تعالج هذا الموقف؟",
    options: [
      "الموافقة لإرضاء العميل",
      "تفعيل إجراءات طلب التغيير (Change Request) وتقييم الأثر",
      "رفض التحدث مع العميل",
      "العمل لساعات إضافية مجانية"
    ],
    correctAnswer: 1,
    explanation: "إدارة نطاق العمل تتطلب توثيقاً رسمياً لأي تعديل لتجنب استنزاف الموارد."
  },
  {
    id: 5,
    type: 'multiple-choice',
    category: 'Global PM Standards',
    question: "في مصفوفة RACI، ما الفرق بين الـ Responsible والـ Accountable؟",
    options: ["لا يوجد فرق بينهما", "الـ Accountable هو الذي يوقع على القرار النهائي ويتحمل المساءلة، بينما الـ Responsible هو المنفذ الفعلي", "الـ Responsible هو المدير دائماً", "الـ Accountable شخص لا علاقة له بالعمل"],
    correctAnswer: 1,
    explanation: "المساءلة (Accountability) تكون لشخص واحد فقط لضمان الحوكمة، بينما التنفيذ (Responsibility) يمكن أن يوزع."
  },

  // --- Category: Tornix Core (15 Questions - 75%) - Derived from Video Content ---
  {
    id: 6,
    type: 'scenario',
    category: 'Tornix Intelligence',
    question: "بناءً على وثائق منصة تورنكس (Tornix)، كم عدد الوكلاء الذكيين (AI Agents) المدمجين في المنصة لخدمة المهام المختلفة؟",
    options: [
      "وكيل واحد فقط",
      "6 وكلاء ذكاء اصطناعي (مثل Cost Estimator, Safety Officer)",
      "10 وكلاء",
      "المنصة لا تستخدم الوكلاء المستقلين"
    ],
    correctAnswer: 1,
    explanation: "تعتمد تورنكس على 6 وكلاء متخصصين متعددي المهام كجزء أساسي من محركها المبني على الذكاء الاصطناعي."
  },
  {
    id: 7,
    type: 'management',
    category: 'Tornix Flows',
    question: "تشير البيانات الرسمية لمنصة Tornix إلى قدرتها على استخراج الكميات (BOQ) بدقة عالية. ما هي نسبة الدقة التي تدعمها المنصة؟",
    options: [
      "دقة تتراوح بين 50% - 60%",
      "دقة استخراج تتجاوز 95% بدعم مزدوج (عربي/إنجليزي)",
      "دقة 100% بدون أي حاجة للتدقيق",
      "لا تدعم استخراج الكميات"
    ],
    correctAnswer: 1,
    explanation: "ميزة استخراج الـ BOQ تعتمد على محركات الـ AI للوصول إلى دقة تزيد عن 95% دعماً للغتين."
  },
  {
    id: 8,
    type: 'visual',
    category: 'Tornix GIS',
    question: "في شاشة الـ GIS داخل فيديو تورنكس، ما الذي يظهره 'التحليل المكاني لجريان المياه' (Spatial Flood Analysis)؟",
    options: [
      "كمية استهلاك الموظفين للمياه",
      "توقع حركة السيول والمناطق المهددة داخل نطاق المشروع عبر خريطة حرارية",
      "تحديد أماكن خزانات المياه الأرضية فقط",
      "رسم حدود الغرف داخل المشروع"
    ],
    correctAnswer: 1,
    explanation: "التكامل المكاني في تورنكس يسمح للمديرين بالتنبؤ بالمخاطر الطبيعية وتجنب الكوارث الميدانية."
  },
  {
    id: 9,
    type: 'scenario',
    category: 'Tornix Execution',
    question: "كيف يتم التحقق من الانجاز الميداني لإصدار المستخلصات المالية في تورنكس؟",
    options: [
      "بناءً على كلام المقاول فقط",
      "عن طريق ربط الوثائق المرفوعة (Nodes) بصور الموقع الموثقة جغرافياً (Geo-tagged photos)",
      "عن طريق قرعة عشوائية",
      "بالانتظار حتى نهاية العام المالي"
    ],
    correctAnswer: 1,
    explanation: "تورنكس يربط بين البيانات المالية والواقع الجغرافي لضمان دقة الصرف والشفافية."
  },
  {
    id: 10,
    type: 'multiple-choice',
    category: 'Tornix PMO',
    question: "في مركز قيادة الاستراتيجية (Strategy Hub) لـ Tornix، ما هي العناصر الأربعة الرئيسية التي تربطها لوحة التحكم؟",
    options: [
      "بطاقة الأداء المتوازن (BSC)، OKRs، مؤشرات الأداء (KPIs)، والتوصيات الذكية (AI Recommendations)",
      "المستندات، المهام، البريد، والتقويم",
      "الخرائط الجغرافية 2D فقط",
      "الاستيراد والتصدير لملفات P6"
    ],
    correctAnswer: 0,
    explanation: "مركز الاستراتيجية يعتبر نقطة الترابط بين أهداف المنظمة التشغيلية وتوصيات الذكاء الاصطناعي."
  },
  {
    id: 11,
    type: 'scenario',
    category: 'Tornix Intelligence',
    question: "ظهر في الفيديو محرك 'Sentiment Analysis' في شاشة المحادثات والاجتماعات. ما فائدته لمدير المشروع؟",
    options: [
      "معرفة ألوان ملابس المشاركين",
      "كشف نبرة التوتر أو الرضا في الفريق والموردين للتنبؤ بنزاعات محتملة",
      "تغيير خلفية الشاشة تلقائياً",
      "حساب عدد الكلمات في الاجتماع"
    ],
    correctAnswer: 1,
    explanation: "تحليل المشاعر يوفر بعداً بشرياً رقمياً يساعد في إدارة العلاقات وحل المشكلات قبل تفاقمها."
  },
  {
    id: 12,
    type: 'management',
    category: 'Tornix Hub',
    question: "ما هي الميزة التي تسمح لـ Tornix بالتعامل مع المشاريع العملاقة (مثل 20 ألف نشاط)؟",
    options: [
      "تقسيم المهام على ملفات Word",
      "الاستيراد المباشر لملفات Primavera (XER) ومعالجتها بمحرك Gantt فائق السرعة",
      "حذف نصف الأنشطة تلقائياً",
      "المنصة لا تدعم أكثر من 100 نشاط"
    ],
    correctAnswer: 1,
    explanation: "تورنكس يمتلك محركاً قوياً يتكامل مع P6 لدعم أضخم مشاريع البنية التحتية."
  },
  {
    id: 13,
    type: 'scenario',
    category: 'Tornix Flows',
    question: "ما هي المراحل الثلاث الأساسية لتدفق المشتريات (Procurement Flow) التي ظهرت في رسم الـ Workflow؟",
    options: [
      "PR -> Approvals -> PO",
      "Call -> Meeting -> Email",
      "Login -> Logout -> Delete",
      "Buy -> Sell -> Return"
    ],
    correctAnswer: 0,
    explanation: "يبدأ المسار بطلب الشراء (PR) ثم المرور بالاعتمادات (Approvals) وينتهي بأمر الشراء (PO)."
  },
  {
    id: 14,
    type: 'management',
    category: 'Tornix Intel',
    question: "قامت منصة تورنكس بتقليل تأخيرات المشاريع بنسبة تصل إلى 40%. ما هي التقنيات الأساسية التي تعتمد عليها لتحقيق ذلك؟",
    options: [
      "التخلي عن التخطيط والبدء الفوري",
      "محاكاة مونت كارلو (Monte Carlo) وجدولة الذكاء الاصطناعي لتوقع ومنع الاختناقات الزمنية",
      "إجبار الفريق على العمل نهاية الأسبوع",
      "تعديل العقد لزيادة المدة الزمنية"
    ],
    correctAnswer: 1,
    explanation: "التنبؤ المبكر بالاختناقات عبر نماذج احصائية يحد من تأخير المشاريع بشكل جوهري."
  },
  {
    id: 15,
    type: 'visual',
    category: 'Tornix Intelligence',
    question: "كيف يتم تلخيص الاجتماعات المسجلة داخل Tornix؟",
    options: [
      "يجب على المدير كتابة التلخيص يدوياً",
      "يقوم الوكيل الذكي (AI Agent) بتوليد محضر اجتماع (Meeting Minutes) آلياً يتضمن القرارات والمهام",
      "يتم إرسال الفيديو بالبريد فقط",
      "يتم حذف الاجتماع بعد تسجيله"
    ],
    correctAnswer: 1,
    explanation: "التلخيص الآلي يضمن توثيق كافة القرارات وربطها بمهام قابلة للتنفيذ فوراً."
  },
  {
    id: 16,
    type: 'scenario',
    category: 'Tornix Execution',
    question: "لدى الموظف الذي ترك المشروع 'Nodes' ومهام عالقة. كيف يعالج تورنكس موازنة الموارد؟",
    options: [
      "تضيع المهام للأبد",
      "عبر ميزة الـ 'Dynamic Handover' التي تنقل كافة المسؤوليات للموظف البديل مع الحفاظ على الأرشيف",
      "يجب إعادة إدخال المهام يدوياً",
      "تجميد المشروع بالكامل"
    ],
    correctAnswer: 1,
    explanation: "تورنكس يضمن استمرارية الأعمال (Business Continuity) عبر إدارة انتقال الصلاحيات والمهام."
  },
  {
    id: 17,
    type: 'management',
    category: 'Tornix Strategy',
    question: "ما هي الركائز الأربع التي يعتمد عليها 'مؤشر صحة المشروع' (Project Health Score) في تورنكس؟",
    options: [
      "الميزانية، الوقت، الجودة، والمخاطر",
      "الاسم، التاريخ، النوع، والموقع",
      "الصوت، الصورة، الفيديو، والنص",
      "الطقس، المسافة، السرعة، والوزن"
    ],
    correctAnswer: 0,
    explanation: "يتم احتساب درجة الصحة عبر تحليل البيانات الحقيقية للجدول والماليات وقوة الحوكمة في المخاطر."
  },
  {
    id: 18,
    type: 'visual',
    category: 'Tornix GIS',
    question: "ما معنى الربط بملفات الـ CAD داخل منصة تورنكس؟",
    options: [
      "تحويل المخططات الهندسية لصور فقط",
      "إمكانية فتح واستعراض ملفات (DXF/DWG) مباشرة داخل المنصة وربطها بالمهام المكانية",
      "تعديل الألوان في ملفات Excel",
      "لا تدعم المنصة ملفات CAD"
    ],
    correctAnswer: 1,
    explanation: "تورنكس يدمج التصميم الهندسي مع الإدارة التشغيلية لتقليل الفجوة بين المكتب والميدان."
  },
  {
    id: 19,
    type: 'scenario',
    category: 'Tornix Intelligence',
    question: "في الفيديو، ظهر وكيل 'Weekly Risk Reporter'. ما هو دوره الأبرز؟",
    options: [
      "إصدار تقرير أسبوعي بالمخاطر الحرجة التي تتجاوز مستوى تسامح المحدد",
      "إرسال رسائل تهنئة للموظفين",
      "تحديد أسعار الوجبات في الكافتيريا",
      "لا يوجد تقارير أسبوعية للمخاطر"
    ],
    correctAnswer: 0,
    explanation: "التقارير الاستباقية تساعد في اتخاذ قرارات تصحيحية قبل تحول الخطر إلى مشكلة واقعية."
  },
  {
    id: 20,
    type: 'multiple-choice',
    category: 'Tornix Hub',
    question: "أين تذهب كافة المستندات والوثائق التي يتم تداولها في المحادثات أو البريد داخل تورنكس؟",
    options: [
      "تختفي بعد أسبوع",
      "يتم أرشفتها تلقائياً في مدير المستندات المركزي (DMS) وربطها بالمشروع المعني",
      "يجب تحميلها على جهاز الشخص فقط",
      "تخزن في ملف واحد غير منظم"
    ],
    correctAnswer: 1,
    explanation: "تورنكس يضمن 'الحقيقة الواحدة' (Single Source of Truth) عبر تنظيم البيانات وترابطها."
  }
];
