import 'dotenv/config';
import mongoose, { Types } from 'mongoose';
import * as bcrypt from 'bcrypt';

import { AdminRole } from '../enums/admin-role.enum.js';
import type {
  ClosureType as ClosureTypeEnum,
  TicketCategory as TicketCategoryEnum,
  TicketPriority as TicketPriorityEnum,
  TicketStatus as TicketStatusEnum,
} from '../../tickets/schemas/ticket.schema.js';
import { AiModelType, TaskProcessingStatus } from '../../outbox/enums/outbox.enums.js';

const ClosureType = {
  StudentConfirmed: 'STUDENT_CONFIRMED' as ClosureTypeEnum,
  AutoClosed: 'AUTO_CLOSED' as ClosureTypeEnum,
} as const;

const TicketCategory = {
  Academic: 'أكاديمي' as TicketCategoryEnum,
  Financial: 'مالي' as TicketCategoryEnum,
  Administrative: 'إداري' as TicketCategoryEnum,
  Services: 'خدمات وتجهيزات' as TicketCategoryEnum,
  Other: 'أخرى' as TicketCategoryEnum,
} as const;

const TicketPriority = {
  Low: 'منخفضة' as TicketPriorityEnum,
  Medium: 'متوسطة' as TicketPriorityEnum,
  High: 'عالية' as TicketPriorityEnum,
  Urgent: 'عاجلة' as TicketPriorityEnum,
} as const;

const TicketStatus = {
  Open: 'قيد الانتظار' as TicketStatusEnum,
  InProgress: 'قيد المعالجة' as TicketStatusEnum,
  Resolved: 'تم الحل' as TicketStatusEnum,
  Reopened: 'مُعاد فتحها' as TicketStatusEnum,
  Closed: 'مغلقة نهائياً' as TicketStatusEnum,
  Rejected: 'مرفوضة' as TicketStatusEnum,
} as const;

interface BranchSeedSpec {
  name: string;
  code: string;
  slug: string;
  deanName: string;
  studentAffairsStaffName: string;
}

const BRANCH_SPECS: BranchSeedSpec[] = [
  {
    name: 'القاهرة',
    code: 'CAI',
    slug: 'cairo',
    deanName: 'أ.د/ طارق محمود الشافعي',
    studentAffairsStaffName: 'أ/ سلمى حسام الدين',
  },
  {
    name: 'الإسكندرية',
    code: 'ALX',
    slug: 'alex',
    deanName: 'أ.د/ هالة إبراهيم سليمان',
    studentAffairsStaffName: 'أ/ كريم محمد الشناوي',
  },
  {
    name: 'بورسعيد',
    code: 'PSD',
    slug: 'portsaid',
    deanName: 'أ.د/ خالد فؤاد المنشاوي',
    studentAffairsStaffName: 'أ/ نهى عبد الله السيد',
  },
  {
    name: 'المنصورة',
    code: 'MNS',
    slug: 'mansoura',
    deanName: 'أ.د/ نادية مصطفى الدسوقي',
    studentAffairsStaffName: 'أ/ حسام أحمد المتولي',
  },
  {
    name: 'طنطا',
    code: 'TNT',
    slug: 'tanta',
    deanName: 'أ.د/ شريف عادل بدر',
    studentAffairsStaffName: 'أ/ ياسمين علي الشوربجي',
  },
  {
    name: 'أسيوط',
    code: 'ASY',
    slug: 'assiut',
    deanName: 'أ.د/ عماد الدين صلاح',
    studentAffairsStaffName: 'أ/ مصطفى محمود عبد الحميد',
  },
  {
    name: 'المنيا',
    code: 'MNY',
    slug: 'minya',
    deanName: 'أ.د/ رانيا حسن الجندي',
    studentAffairsStaffName: 'أ/ آية جمال عبد الناصر',
  },
];

const DEPARTMENT_TEMPLATES = [
  { name: 'شؤون التعليم والطلاب', code: 'STU' },
  { name: 'الشؤون المالية والمصروفات', code: 'FIN' },
  { name: 'الإدارة العامة لرعاية الطلاب', code: 'WEL' },
  { name: 'إدارة الخدمات والتجهيزات والمنشآت', code: 'FAC' },
];

interface TicketSeedSpec {
  ticketNumber: string;
  studentName: string;
  studentEmail: string;
  studentPhone: string;
  branchCode: string;
  deptCode: string;
  category: TicketCategoryEnum;
  priority: TicketPriorityEnum;
  status: TicketStatusEnum;
  subject: string;
  description: string;
  summary: string;
  confidence: number;
  hoursAgoCreated: number;
  hoursAfterCreatedDispatched?: number;
  hoursAfterCreatedResolved?: number;
  isEscalatedToPresident?: boolean;
  escalationReason?: string;
  isEscalatedToCentralHead?: boolean;
  centralEscalationReason?: string;
  dispatchNote?: string;
  resolverEmail?: string;
  justification?: string;
  confirmationWindowHoursLeft?: number;
  closureType?: ClosureTypeEnum;
  studentRating?: number;
  studentFeedback?: string;
  reopenEntries?: Array<{
    reopenNumber: number;
    reason: string;
    previousResolverEmail: string;
    previousJustification: string;
    escalatedToCentralHead: boolean;
    hoursAgoReopened: number;
  }>;
}

const TICKET_SPECS: TicketSeedSpec[] = [
  // ── 8 Open tickets (awaiting Central Complaints Head Triage Gate — default Medium priority) ──
  {
    ticketNumber: 'TCK-SEED-0001',
    studentName: 'أحمد محمود عبد الرحمن',
    studentEmail: 'ahmed.mahmoud@sams-student.edu.eg',
    studentPhone: '+201012340001',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'عدم ظهور مقرر بحوث العمليات في جدول الامتحانات النهائية',
    description: 'قمت بتسجيل مقرر بحوث العمليات في بداية الفصل الدراسي وتم سداد الرسوم بالكامل، لكن المادة لا تظهر في جدول الامتحانات النهائية الخاص بي قبل الامتحان بـ 48 ساعة.',
    summary: 'مقرر مسجل ومدفوع الرسوم غير ظاهر في جدول الامتحانات النهائية للطالب بفرع القاهرة.',
    confidence: 0.94,
    hoursAgoCreated: 2,
  },
  {
    ticketNumber: 'TCK-SEED-0002',
    studentName: 'مريم طارق إبراهيم',
    studentEmail: 'mariam.tarek@sams-student.edu.eg',
    studentPhone: '+201012340002',
    branchCode: 'ALX',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'ازدواجية خصم المصروفات الدراسية عبر الدفع الإلكتروني',
    description: 'عند سداد مصروفات الفصل الدراسي الثاني عبر بوابة الدفع الإلكتروني تم خصم المبلغ مرتين من البطاقة البنكية ولم يظهر سوى إيصال واحد على حسابي بالبوابة.',
    summary: 'خصم مزدوج للمصروفات الدراسية عبر الدفع الإلكتروني بفرع الإسكندرية مع طلب تسوية أو استرداد.',
    confidence: 0.96,
    hoursAgoCreated: 4,
  },
  {
    ticketNumber: 'TCK-SEED-0003',
    studentName: 'يوسف خالد حسنين',
    studentEmail: 'youssef.khaled@sams-student.edu.eg',
    studentPhone: '+201012340003',
    branchCode: 'PSD',
    deptCode: 'FAC',
    category: TicketCategory.Services,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'تعطل أجهزة التكييف والإضاءة في مدرج رقم 3',
    description: 'مدرج رقم 3 في فرع بورسعيد يعاني من تعطل التكييف وضعف الإضاءة منذ أسبوعين مما يؤثر على تركيز الطلاب أثناء المحاضرات الصباحية.',
    summary: 'بلاغ صيانة لتعطل التكييف وضعف الإضاءة بمدرج 3 في فرع بورسعيد.',
    confidence: 0.91,
    hoursAgoCreated: 6,
  },
  {
    ticketNumber: 'TCK-SEED-0004',
    studentName: 'نورهان عادل مصطفى',
    studentEmail: 'nourhan.adel@sams-student.edu.eg',
    studentPhone: '+201012340004',
    branchCode: 'MNS',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'تأخر استخراج شهادة القيد الموجهة للتأمين الصحي',
    description: 'تقدمت بطلب استخراج شهادة قيد مختومة منذ عشرة أيام وقدمت كافة المستندات المطلوبة ولم أستلم الشهادة حتى الآن رغم حاجتي العاجلة لها.',
    summary: 'تأخر إصدار شهادة قيد رسمية للتأمين الصحي بفرع المنصورة لمدة عشرة أيام.',
    confidence: 0.89,
    hoursAgoCreated: 8,
  },
  {
    ticketNumber: 'TCK-SEED-0005',
    studentName: 'عمر سامي الشربيني',
    studentEmail: 'omar.sami@sams-student.edu.eg',
    studentPhone: '+201012340005',
    branchCode: 'TNT',
    deptCode: 'WEL',
    category: TicketCategory.Other,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'مقترح مد ساعات عمل المكتبة خلال فترة الامتحانات',
    description: 'نقترح مد ساعات عمل المكتبة المركزية بفرع طنطا حتى الساعة السادسة مساءً خلال أسابيع الامتحانات لإتاحة مكان هادئ للمذاكرة للطلاب المغتربين.',
    summary: 'مقترح طلابي بتمديد ساعات عمل مكتبة فرع طنطا خلال موسم الامتحانات.',
    confidence: 0.87,
    hoursAgoCreated: 10,
  },
  {
    ticketNumber: 'TCK-SEED-0006',
    studentName: 'سارة عبد الله قاسم',
    studentEmail: 'sara.abdallah@sams-student.edu.eg',
    studentPhone: '+201012340006',
    branchCode: 'ASY',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'خطأ في رصد درجة أعمال السنة لمقرر مبادئ المحاسبة',
    description: 'حضرت كافة السكاشن وسلمت جميع التكليفات وحصلت على 18 من 20 في امتحان منتصف الترم لكن درجة أعمال السنة ظهرت 8 فقط على البوابة.',
    summary: 'اعتراض طالبة بفرع أسيوط على خطأ ظاهر في رصد درجة أعمال السنة لمادة مبادئ المحاسبة.',
    confidence: 0.95,
    hoursAgoCreated: 12,
  },
  {
    ticketNumber: 'TCK-SEED-0007',
    studentName: 'كريم أشرف منصور',
    studentEmail: 'karim.ashraf@sams-student.edu.eg',
    studentPhone: '+201012340007',
    branchCode: 'MNY',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'طلب تقسيط مصروفات الفصل الدراسي الثاني لظروف اجتماعية',
    description: 'أرجو الموافقة على تقسيط مصروفات الفصل الدراسي الثاني على دفعتين نظراً لظروف أسرية طارئة وقد أرفقت ما يفيد الحالة الاجتماعية لدى رعاية الطلاب.',
    summary: 'طلب تقسيط للمصروفات الدراسية بفرع المنيا بسبب ظروف اجتماعية طارئة.',
    confidence: 0.92,
    hoursAgoCreated: 14,
  },
  {
    ticketNumber: 'TCK-SEED-0008',
    studentName: 'دينا هشام فوزي',
    studentEmail: 'dina.hesham@sams-student.edu.eg',
    studentPhone: '+201012340008',
    branchCode: 'CAI',
    deptCode: 'FAC',
    category: TicketCategory.Services,
    priority: TicketPriority.Medium,
    status: TicketStatus.Open,
    subject: 'بطء شديد وانقطاع متكرر لشبكة الإنترنت بمعمل الحاسب 2',
    description: 'أثناء تطبيقات مقرر نظم المعلومات الإدارية في معمل الحاسب 2 بفرع القاهرة ينقطع الاتصال بالشبكة باستمرار ولا تعمل عدة أجهزة بشكل سليم.',
    summary: 'مشكلة تقنية في الشبكة وأجهزة معمل الحاسب 2 بفرع القاهرة تؤثر على المحاضرات العملية.',
    confidence: 0.93,
    hoursAgoCreated: 16,
  },

  // ── 9 InProgress tickets (dispatched across all 7 branches with official priorities) ──
  {
    ticketNumber: 'TCK-SEED-0009',
    studentName: 'محمود وليد الشرقاوي',
    studentEmail: 'mahmoud.walid@sams-student.edu.eg',
    studentPhone: '+201012340009',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.InProgress,
    subject: 'تعارض موعد امتحانين في نفس اليوم واللجنة للفرقة الرابعة',
    description: 'يوجد تعارض مباشر بين موعد امتحان مقرر التحليل المالي ومقرر التسويق الدولي يوم الثلاثاء القادم في نفس التوقيت بالنسبة للطلاب المحملين بمواد.',
    summary: 'تعارض زمني عاجل في جدول امتحانات الفرقة الرابعة بفرع القاهرة يتطلب تعديل لجنة.',
    confidence: 0.97,
    hoursAgoCreated: 20,
    hoursAfterCreatedDispatched: 2,
    dispatchNote: 'حالة عاجلة لارتباطها بامتحان وشيك؛ يرجى التنسيق مع الكنترول اليوم.',
  },
  {
    ticketNumber: 'TCK-SEED-0010',
    studentName: 'ندى ياسر الجمل',
    studentEmail: 'nada.yasser@sams-student.edu.eg',
    studentPhone: '+201012340010',
    branchCode: 'CAI',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.High,
    status: TicketStatus.InProgress,
    subject: 'تأخر رد مبلغ التأمين المستحق بعد التخرج',
    description: 'أتممت كافة إجراءات إخلاء الطرف منذ شهرين وتقدمت بطلب استرداد مبلغ التأمين، وحتى الآن لم يتم صرف الشيك أو التحويل.',
    summary: 'طلب متابعة صرف مبلغ التأمين المستحق لخريجة بفرع القاهرة بعد إخلاء الطرف.',
    confidence: 0.94,
    hoursAgoCreated: 30,
    hoursAfterCreatedDispatched: 3,
    dispatchNote: 'يرجى مراجعة الشؤون المالية والإفادة بموعد الصرف.',
  },
  {
    ticketNumber: 'TCK-SEED-0011',
    studentName: 'مصطفى علاء الدين',
    studentEmail: 'mostafa.alaa@sams-student.edu.eg',
    studentPhone: '+201012340011',
    branchCode: 'ALX',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.InProgress,
    subject: 'إعادة قيد مقرر تم حذفه خطأ أثناء فترة التعديل',
    description: 'أثناء تعديل التسجيل الإلكتروني تم حذف مقرر الإحصاء التطبيقي عن طريق خطأ تقني ولم أتمكن من إعادته بعد إغلاق البوابة.',
    summary: 'حذف غير مقصود لمقرر الإحصاء التطبيقي بفرع الإسكندرية وطلب إعادته يدوياً.',
    confidence: 0.92,
    hoursAgoCreated: 36,
    hoursAfterCreatedDispatched: 4,
    dispatchNote: 'يرجى فحص سجل التسجيل وإعادة المقرر في حال استيفاء الضوابط.',
  },
  {
    ticketNumber: 'TCK-SEED-0012',
    studentName: 'هدير مجدي عفيفي',
    studentEmail: 'hadeer.magdy@sams-student.edu.eg',
    studentPhone: '+201012340012',
    branchCode: 'PSD',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.InProgress,
    subject: 'تعديل خطأ إملائي في الاسم باللغة الإنجليزية على الكارنيه',
    description: 'الاسم باللغة الإنجليزية على الكارنيه الجامعي يحتوي على حرف خطأ مما يسبب مشكلة عند التقديم للتدريب الصيفي، وأرجو تصحيحه في قاعدة البيانات.',
    summary: 'طلب تصحيح إملائي للاسم الإنجليزي على الكارنيه الجامعي بفرع بورسعيد.',
    confidence: 0.91,
    hoursAgoCreated: 42,
    hoursAfterCreatedDispatched: 5,
    dispatchNote: 'يرجى مطابقة جواز السفر أو شهادة الميلاد وتحديث السجل.',
  },
  {
    ticketNumber: 'TCK-SEED-0013',
    studentName: 'إسلام حسني الديب',
    studentEmail: 'islam.hosny@sams-student.edu.eg',
    studentPhone: '+201012340013',
    branchCode: 'MNS',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.InProgress,
    subject: 'عدم اعتماد العذر الطبي المقبول لتغيب امتحان منتصف الترم',
    description: 'تقدمت بتقرير طبي معتمد من مستشفى الجامعة يفيد دخولي الطوارئ يوم امتحان منتصف الترم وحتى الآن لم يتم جدولة الامتحان التكميلي.',
    summary: 'تأخر اعتماد عذر طبي وجدولة امتحان تكميلي لطالب بفرع المنصورة.',
    confidence: 0.95,
    hoursAgoCreated: 48,
    hoursAfterCreatedDispatched: 3,
    dispatchNote: 'عاجل: يرجى مراجعة اللجنة الطبية وإخطار الطالب بموعد التكميلي.',
  },
  {
    ticketNumber: 'TCK-SEED-0014',
    studentName: 'روان نبيل زكريا',
    studentEmail: 'rawan.nabil@sams-student.edu.eg',
    studentPhone: '+201012340014',
    branchCode: 'TNT',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Low,
    status: TicketStatus.InProgress,
    subject: 'استفسار عن إجراءات التحويل الداخلي إلى شعبة اللغة الإنجليزية',
    description: 'أرغب في معرفة الموعد الرسمي والشروط المطلوبة للتحويل من الشعبة العربية إلى شعبة اللغة الإنجليزية بداية من العام الجامعي القادم.',
    summary: 'استفسار إداري حول شروط ومواعيد التحويل الداخلي لشعبة اللغة الإنجليزية بفرع طنطا.',
    confidence: 0.88,
    hoursAgoCreated: 52,
    hoursAfterCreatedDispatched: 6,
    dispatchNote: 'يرجى تزويد الطالبة بلائحة التحويل الداخلي والمواعيد المعتمدة.',
  },
  {
    ticketNumber: 'TCK-SEED-0015',
    studentName: 'عبد الرحمن سعيد حامد',
    studentEmail: 'abdelrahman.saeed@sams-student.edu.eg',
    studentPhone: '+201012340015',
    branchCode: 'ASY',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.InProgress,
    subject: 'طلب مراجعة تظلم نتيجة مقرر الاقتصاد الكلي',
    description: 'تقدمت بتظلم رسمي وسددت الرسوم لمراجعة ورقة إجابة مقرر الاقتصاد الكلي ولم تصلني نتيجة المراجعة رغم مرور أكثر من أسبوعين.',
    summary: 'متابعة تظلم أكاديمي مسدد الرسوم لمقرر الاقتصاد الكلي بفرع أسيوط.',
    confidence: 0.93,
    hoursAgoCreated: 56,
    hoursAfterCreatedDispatched: 4,
    dispatchNote: 'يرجى موافاة الطالب بنتيجة فحص كراسة الإجابة.',
  },
  {
    ticketNumber: 'TCK-SEED-0016',
    studentName: 'فاطمة الزهراء محمد',
    studentEmail: 'fatma.zahraa@sams-student.edu.eg',
    studentPhone: '+201012340016',
    branchCode: 'MNY',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.InProgress,
    subject: 'تأخر استخراج بيان درجات موثق للتقديم في منحة تدريبية',
    description: 'أحتاج بيان درجات معتمد للفرق الثلاث الأولى قبل نهاية الأسبوع للتقديم في منحة تدريبية بالبنك المركزي، والطلب معلق في شؤون الطلاب منذ أسبوع.',
    summary: 'استعجال استخراج بيان درجات معتمد لطالبة بفرع المنيا للتقديم في منحة.',
    confidence: 0.91,
    hoursAgoCreated: 60,
    hoursAfterCreatedDispatched: 5,
    dispatchNote: 'يرجى سرعة مراجعة التقديرات وإصدار بيان الدرجات.',
  },
  {
    ticketNumber: 'TCK-SEED-0017',
    studentName: 'زياد محمد عبد الفتاح',
    studentEmail: 'ziad.mohamed@sams-student.edu.eg',
    studentPhone: '+201012340017',
    branchCode: 'CAI',
    deptCode: 'FAC',
    category: TicketCategory.Services,
    priority: TicketPriority.High,
    status: TicketStatus.InProgress,
    subject: 'مشكلة في بوابات الدخول الإلكترونية وازدحام الصباح',
    description: 'اثنتان من بوابات الدخول الإلكترونية بالمقر الرئيسي معطلتان منذ ثلاثة أيام مما يتسبب في تكدس شديد وتأخر الطلاب عن المحاضرة الأولى.',
    summary: 'عطل في بوابات الدخول الإلكترونية بفرع القاهرة يسبب تكدساً صباحياً.',
    confidence: 0.94,
    hoursAgoCreated: 64,
    hoursAfterCreatedDispatched: 3,
    dispatchNote: 'يرجى تدخل فريق الصيانة وتوفير مسار بديل مؤقت.',
  },

  // ── 10 Resolved tickets (with realistic resolution.resolvedBy across staff & deans!) ──
  {
    ticketNumber: 'TCK-SEED-0018',
    studentName: 'سيف الدين عمرو طه',
    studentEmail: 'seif.amr@sams-student.edu.eg',
    studentPhone: '+201012340018',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.Resolved,
    subject: 'تصحيح رصد درجة امتحان نهاية الفصل في مقرر الإدارة الاستراتيجية',
    description: 'ظهرت النتيجة غائب في مقرر الإدارة الاستراتيجية رغم حضوري الامتحان وتوقيعي في كشف الحضور باللجنة رقم 5.',
    summary: 'خطأ رصد غياب لطالب حاضر في امتحان الإدارة الاستراتيجية بفرع القاهرة.',
    confidence: 0.98,
    hoursAgoCreated: 96,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 14,
    resolverEmail: 'staff.cairo@academy.edu',
    justification: 'تمت مراجعة كشف حضور اللجنة رقم 5 وكراسة الإجابة بالتنسيق مع الكنترول، وتصحيح الرصد رسمياً وظهرت الدرجة الصحيحة على بوابة الطالب.',
  },
  {
    ticketNumber: 'TCK-SEED-0019',
    studentName: 'منة الله أحمد رشدي',
    studentEmail: 'menna.roshdy@sams-student.edu.eg',
    studentPhone: '+201012340019',
    branchCode: 'CAI',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.High,
    status: TicketStatus.Resolved,
    subject: 'عدم تفعيل حالة السداد بعد الدفع عبر فوري',
    description: 'سددت المصروفات الدراسية عبر كود فوري منذ 4 أيام ومع ذلك يظهر الحساب غير مسدد مما يمنعني من تنزيل الجدول الدراسي.',
    summary: 'تأخر انعكاس عملية سداد فوري على حساب طالبة بفرع القاهرة.',
    confidence: 0.96,
    hoursAgoCreated: 110,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 18,
    resolverEmail: 'finance.cairo@academy.edu',
    justification: 'تمت مطابقة رقم المرجع مع كشف تحصيل فوري وتفعيل حالة السداد على النظام المالي وبوابة التسجيل الأكاديمي بنجاح.',
  },
  {
    ticketNumber: 'TCK-SEED-0020',
    studentName: 'أحمد هشام البنا',
    studentEmail: 'ahmed.elbanna@sams-student.edu.eg',
    studentPhone: '+201012340020',
    branchCode: 'CAI',
    deptCode: 'FAC',
    category: TicketCategory.Services,
    priority: TicketPriority.Medium,
    status: TicketStatus.Resolved,
    subject: 'عطل جهاز العرض (Data Show) بقاعة المحاضرات 204',
    description: 'جهاز العرض في قاعة 204 لا يعمل منذ بداية الأسبوع مما يصعب متابعة الشرائح والرسوم البيانية في المحاضرات.',
    summary: 'بلاغ صيانة لجهاز العرض بقاعة 204 في فرع القاهرة.',
    confidence: 0.95,
    hoursAgoCreated: 120,
    hoursAfterCreatedDispatched: 4,
    hoursAfterCreatedResolved: 22,
    resolverEmail: 'facilities.cairo@academy.edu',
    justification: 'تم فحص جهاز العرض واستبدال كابل التوصيل واللمبة الداخلية وتجربة القاعة بالكامل وأصبحت تعمل بكفاءة تامة.',
  },
  {
    ticketNumber: 'TCK-SEED-0021',
    studentName: 'لوجين شريف خليل',
    studentEmail: 'lojain.sherif@sams-student.edu.eg',
    studentPhone: '+201012340021',
    branchCode: 'ALX',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.Resolved,
    subject: 'فتح شعبة إضافية لمقرر المحاسبة الإدارية المتقدمة',
    description: 'امتلأت الشعبة الوحيدة المتاحة لمقرر المحاسبة الإدارية بالكامل ويوجد أكثر من 35 طالباً بالفرقة الرابعة لم يتمكنوا من التسجيل.',
    summary: 'طلب فتح شعبة إضافية لاستيعاب طلاب الفرقة الرابعة بفرع الإسكندرية.',
    confidence: 0.93,
    hoursAgoCreated: 132,
    hoursAfterCreatedDispatched: 4,
    hoursAfterCreatedResolved: 28,
    resolverEmail: 'dean.alex@academy.edu',
    justification: 'تمت الموافقة على فتح شعبة ثانية لمقرر المحاسبة الإدارية المتقدمة وإتاحة التسجيل لجميع الطلاب المتضررين وإخطارهم عبر البوابة.',
  },
  {
    ticketNumber: 'TCK-SEED-0022',
    studentName: 'مازن عصام رجب',
    studentEmail: 'mazen.essam@sams-student.edu.eg',
    studentPhone: '+201012340022',
    branchCode: 'ALX',
    deptCode: 'WEL',
    category: TicketCategory.Other,
    priority: TicketPriority.Low,
    status: TicketStatus.Resolved,
    subject: 'طلب دعم نشاط فريق ريادة الأعمال الطلابي وتخصيص قاعة',
    description: 'نرجو الموافقة على تخصيص قاعة لعقد ورشة عمل أسبوعية لريادة الأعمال بالتعاون مع خريجي الأكاديمية خلال الشهر القادم.',
    summary: 'طلب تخصيص قاعة لدعم نشاط طلابي لريادة الأعمال بفرع الإسكندرية.',
    confidence: 0.9,
    hoursAgoCreated: 144,
    hoursAfterCreatedDispatched: 5,
    hoursAfterCreatedResolved: 30,
    resolverEmail: 'welfare.alex@academy.edu',
    justification: 'تمت الموافقة على خطة النشاط وحجز قاعة الندوات يوم الأربعاء أسبوعياً من الساعة 12 ظهراً حتى 2 عصراً تحت إشراف رعاية الطلاب.',
  },
  {
    ticketNumber: 'TCK-SEED-0023',
    studentName: 'حبيبة محمد صابر',
    studentEmail: 'habiba.saber@sams-student.edu.eg',
    studentPhone: '+201012340023',
    branchCode: 'PSD',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.Resolved,
    subject: 'تجديد كارنيه الأكاديمية المفقود قبل امتحانات الفصل',
    description: 'فقدت الكارنيه الجامعي وتقدمت ببلاغ فقد وسددت رسوم بدل الفاقد وأرجو سرعة الطباعة قبل دخول الامتحانات الأسبوع المقبل.',
    summary: 'استعجال طباعة بدل فاقد للكارنيه الجامعي بفرع بورسعيد قبل الامتحانات.',
    confidence: 0.94,
    hoursAgoCreated: 150,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 16,
    resolverEmail: 'staff.portsaid@academy.edu',
    justification: 'تمت مراجعة إيصال سداد بدل الفاقد وطباعة الكارنيه الجديد واعتماده وأصبح جاهزاً للاستلام من مكتب شؤون الطلاب بالفرع.',
  },
  {
    ticketNumber: 'TCK-SEED-0024',
    studentName: 'بلال وائل الشحات',
    studentEmail: 'belal.wael@sams-student.edu.eg',
    studentPhone: '+201012340024',
    branchCode: 'MNS',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.Resolved,
    subject: 'تصحيح المعدل التراكمي GPA بعد اجتياز مقرر صيفي',
    description: 'اجتزت مقرر اللغة الإنجليزية للأعمال في الفصل الصيفي بتقدير جيد جداً ولكن المعدل التراكمي لم يتم تحديثه على كشف الدرجات.',
    summary: 'عدم احتساب نتيجة مقرر صيفي ضمن المعدل التراكمي لطالب بفرع المنصورة.',
    confidence: 0.95,
    hoursAgoCreated: 168,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 24,
    resolverEmail: 'staff.mansoura@academy.edu',
    justification: 'تمت مراجعة نتيجة الفصل الصيفي وإعادة احتساب المعدل التراكمي على النظام الأكاديمي وتحديث كشف الدرجات الإلكتروني بنجاح.',
  },
  {
    ticketNumber: 'TCK-SEED-0025',
    studentName: 'شهد أيمن بدوي',
    studentEmail: 'shahd.ayman@sams-student.edu.eg',
    studentPhone: '+201012340025',
    branchCode: 'TNT',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.Resolved,
    subject: 'اعتماد خطاب التدريب الصيفي الموجه لأحد البنوك الوطنية',
    description: 'أرجو سرعة اعتماد وختم خطاب الترشيح للتدريب الصيفي المقدم لشؤون الطلاب بفرع طنطا لانتهاء موعد التقديم غداً.',
    summary: 'استعجال اعتماد خطاب تدريب صيفي لطالبة بفرع طنطا.',
    confidence: 0.92,
    hoursAgoCreated: 180,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 10,
    resolverEmail: 'dean.tanta@academy.edu',
    justification: 'تم توقيع واعتماد خطاب التدريب الصيفي بختم الفرع وتسليم نسخة إلكترونية وأصلية للطالبة في الموعد المحدد.',
  },
  {
    ticketNumber: 'TCK-SEED-0026',
    studentName: 'علي حسن الأسيوطي',
    studentEmail: 'ali.hassan@sams-student.edu.eg',
    studentPhone: '+201012340026',
    branchCode: 'ASY',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Medium,
    status: TicketStatus.Resolved,
    subject: 'إضافة اسم الطالب لقوائم السكاشن العملية لمادة نظم المعلومات',
    description: 'لم يظهر اسمي في أي من مجموعات السكاشن العملية لمقرر نظم المعلومات الإدارية رغم تسجيلي للمادة ضمن الجدول الرسمي.',
    summary: 'عدم إدراج طالب مسجل ضمن قوائم السكاشن العملية بفرع أسيوط.',
    confidence: 0.93,
    hoursAgoCreated: 192,
    hoursAfterCreatedDispatched: 4,
    hoursAfterCreatedResolved: 20,
    resolverEmail: 'staff.assiut@academy.edu',
    justification: 'تم إدراج اسم الطالب في المجموعة العملية (ب) وإبلاغ المعيد المختص وتحديث كشوف الحضور الرسمية بالفرع.',
  },
  {
    ticketNumber: 'TCK-SEED-0027',
    studentName: 'آلاء مصطفى عبد الجواد',
    studentEmail: 'alaa.mostafa@sams-student.edu.eg',
    studentPhone: '+201012340027',
    branchCode: 'MNY',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Low,
    status: TicketStatus.Resolved,
    subject: 'تحديث رقم الهاتف والبريد الإلكتروني المسجل على نظام الطلاب',
    description: 'تغير رقم هاتفي الشخصي ولم أعد أستلم رسائل التنبيهات الأكاديمية، وأرجو تحديث بيانات التواصل في ملفي الرسمي.',
    summary: 'طلب تحديث بيانات التواصل (الهاتف والبريد) لطالبة بفرع المنيا.',
    confidence: 0.9,
    hoursAgoCreated: 200,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 12,
    resolverEmail: 'staff.minya@academy.edu',
    justification: 'تم التحقق من هوية الطالبة وتحديث رقم الهاتف والبريد الإلكتروني الرسمي في قاعدة بيانات شؤون الطلاب بالفرع.',
  },

  // ── 2 Rejected tickets (with formal justified rejections & resolvedBy) ──
  {
    ticketNumber: 'TCK-SEED-0028',
    studentName: 'رامي سمير جرجس',
    studentEmail: 'ramy.samir@sams-student.edu.eg',
    studentPhone: '+201012340028',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Medium,
    status: TicketStatus.Rejected,
    subject: 'طلب إعفاء من حضور نسبة الغياب القانونية دون عذر مقبول',
    description: 'تجاوزت نسبة الغياب 30% في مقرر القانون التجاري بسبب انشغالي بعمل خاص وأرجو السماح بدخول الامتحان دون تقديم عذر رسمي.',
    summary: 'طلب استثناء من نسبة الحضور القانونية لعمل خاص دون مستند عذر مقبول بفرع القاهرة.',
    confidence: 0.91,
    hoursAgoCreated: 210,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 26,
    resolverEmail: 'dean.cairo@academy.edu',
    justification: 'تقرر رفض الطلب لعدم انطباق شروط الأعذار القهرية المنصوص عليها في اللائحة الأكاديمية المعتمدة لتجاوز نسبة الغياب المقررة قانوناً.',
  },
  {
    ticketNumber: 'TCK-SEED-0029',
    studentName: 'طارق عماد فكري',
    studentEmail: 'tarek.emad@sams-student.edu.eg',
    studentPhone: '+201012340029',
    branchCode: 'PSD',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.Low,
    status: TicketStatus.Rejected,
    subject: 'طلب استرداد كامل المصروفات بعد مرور شهرين من الدراسة',
    description: 'رغم انتظامي في حضور المحاضرات لمدة شهرين أرغب في استرداد كامل المصروفات الدراسية بنسبة 100% بعد سحب الملف.',
    summary: 'طلب استرداد كامل للمصروفات الدراسية بعد مرور شهرين من بدء الفصل بفرع بورسعيد.',
    confidence: 0.93,
    hoursAgoCreated: 220,
    hoursAfterCreatedDispatched: 4,
    hoursAfterCreatedResolved: 32,
    resolverEmail: 'dean.portsaid@academy.edu',
    justification: 'لا يجوز استرداد كامل المصروفات بعد انقضاء المدة القانونية للاسترداد المحددة باللائحة المالية (أول أسبوعين من بدء الدراسة)؛ يُرجى مراجعة الشؤون المالية للتسوية الجزئية وفق اللائحة.',
  },

  // ── 3 Presidential Escalations (2 pending sovereign decision, 1 resolved by President!) ──
  {
    ticketNumber: 'TCK-SEED-0030',
    studentName: 'حسام الدين إبراهيم عبد العال',
    studentEmail: 'hossam.ibrahim@sams-student.edu.eg',
    studentPhone: '+201012340030',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.InProgress,
    subject: 'التماس استثنائي لإعادة القيد بعد ظروف صحية قهرية موثقة',
    description: 'أصبت بحادث سير استلزم علاجاً لمدة عام دراسي كامل مما أدى لاستنفاد مرات القيد، وأرفقت كافة التقارير الطبية الحكومية المعتمدة التماساً لقرار استثنائي بإعادة القيد.',
    summary: 'التماس سيادي لإعادة القيد استثنائياً بسبب عذر طبي قهري موثق بفرع القاهرة.',
    confidence: 0.97,
    hoursAgoCreated: 26,
    hoursAfterCreatedDispatched: 2,
    isEscalatedToPresident: true,
    escalationReason: 'التماس استثنائي لإعادة القيد يتجاوز صلاحية الفرع ويستوجب قراراً سيادياً من معالي رئيس الأكاديمية بعد فحص التقارير الطبية.',
  },
  {
    ticketNumber: 'TCK-SEED-0031',
    studentName: 'ياسمين محمد السعيد',
    studentEmail: 'yasmin.elsaeed@sams-student.edu.eg',
    studentPhone: '+201012340031',
    branchCode: 'MNS',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.Urgent,
    status: TicketStatus.InProgress,
    subject: 'التماس منحة إعفاء كلي من المصروفات بعد وفاة العائل',
    description: 'توفي والدي خلال الشهر الماضي وتغير الوضع المادي للأسرة بالكامل وأنا من أوائل الفرقة الثالثة بتقدير امتياز، وأتقدم بالتماس للإعفاء الكلي من المصروفات لاستكمال دراستي.',
    summary: 'التماس إعفاء كلي من المصروفات لطالبة متفوقة بفرع المنصورة لظروف وفاة العائل.',
    confidence: 0.96,
    hoursAgoCreated: 38,
    hoursAfterCreatedDispatched: 3,
    isEscalatedToPresident: true,
    escalationReason: 'طلب إعفاء كلي من المصروفات لحالة اجتماعية إنسانية متفوقة أكاديمياً يتطلب اعتماداً مباشراً من رئاسة الأكاديمية.',
  },
  {
    ticketNumber: 'TCK-SEED-0032',
    studentName: 'أحمد جمال عبد اللطيف',
    studentEmail: 'ahmed.gamal@sams-student.edu.eg',
    studentPhone: '+201012340032',
    branchCode: 'ALX',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.Resolved,
    subject: 'التماس اعتماد معادلة مقررات لانتقال طالب متفوق من جامعة حكومية',
    description: 'تقدمت بطلب نقل ومعادلة مقررات ناجح بها بتقدير امتياز من جامعة حكومية مناظرة وتأخر البت في ملف المعادلة قبل بدء تسجيل المقررات.',
    summary: 'التماس معادلة مقررات وانتقال أكاديمي لطالب بفرع الإسكندرية.',
    confidence: 0.95,
    hoursAgoCreated: 160,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 36,
    isEscalatedToPresident: true,
    escalationReason: 'حالة معادلة استثنائية تتطلب اعتماد مجلس الشؤون الأكاديمية ومكتب رئيس الأكاديمية.',
    resolverEmail: 'president@academy.edu',
    justification: 'بناءً على توصية لجنة المعادلات ومراجعة المحتوى العلمي للمقررات، تقرر اعتماد المعادلة الرسمية والسماح للطالب بالتسجيل الفوري بفرع الإسكندرية.',
  },
  // ── 6 Two-Step Closure + Reopen Lifecycle Tickets (TCK-SEED-0033..0038) ──
  {
    ticketNumber: 'TCK-SEED-0033',
    studentName: 'ياسر عادل فتحي',
    studentEmail: 'yasser.adel@sams-student.edu.eg',
    studentPhone: '+201012340033',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.Resolved,
    subject: 'تعديل قيد شعبة اللغة الإنجليزية بعد سداد فروق المصروفات',
    description: 'قمت بسداد فروق التحويل إلى شعبة اللغة الإنجليزية منذ أسبوع ولم يتم تحديث الشعبة على حسابي الإلكتروني حتى الآن.',
    summary: 'طلب تحديث قيد الطالب لشعبة اللغة الإنجليزية بفرع القاهرة بعد سداد الرسوم.',
    confidence: 0.93,
    hoursAgoCreated: 30,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 22,
    resolverEmail: 'staff.cairo@academy.edu',
    justification: 'تمت مراجعة إيصال السداد المالي وتحديث قيد الطالب رسمياً إلى شعبة اللغة الإنجليزية على نظام شؤون الطلاب.',
    confirmationWindowHoursLeft: 64,
  },
  {
    ticketNumber: 'TCK-SEED-0034',
    studentName: 'نور حسن إبراهيم',
    studentEmail: 'nour.hassan@sams-student.edu.eg',
    studentPhone: '+201012340034',
    branchCode: 'ALX',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.Medium,
    status: TicketStatus.Resolved,
    subject: 'طلب تسوية غرامة تأخير سداد قيد الفصل الدراسي',
    description: 'حدث عطل في بوابة الدفع الإلكتروني يوم الإغلاق وتسبب ذلك في احتساب غرامة تأخير غير مستحقة على حسابي.',
    summary: 'اعتراض على غرامة تأخير سداد بسبب عطل تقني ببوابة الدفع بفرع الإسكندرية.',
    confidence: 0.91,
    hoursAgoCreated: 26,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 18,
    resolverEmail: 'dean.alex@academy.edu',
    justification: 'تم التحقق من سجل محاولات الدفع الإلكتروني وإلغاء غرامة التأخير بالكامل عن حساب الطالبة.',
    confirmationWindowHoursLeft: 68,
  },
  {
    ticketNumber: 'TCK-SEED-0035',
    studentName: 'منة الله طارق زكي',
    studentEmail: 'menna.tarek@sams-student.edu.eg',
    studentPhone: '+201012340035',
    branchCode: 'CAI',
    deptCode: 'FIN',
    category: TicketCategory.Financial,
    priority: TicketPriority.High,
    status: TicketStatus.Closed,
    subject: 'استرداد مبلغ تأمين المعمل بعد التخرج',
    description: 'أنهيت إجراءات إخلاء الطرف منذ شهر ولم يتم صرف شيك استرداد مبلغ تأمين المعمل حتى الآن.',
    summary: 'طلب صرف مستحقات تأمين المعمل لخريجة بفرع القاهرة.',
    confidence: 0.95,
    hoursAgoCreated: 96,
    hoursAfterCreatedDispatched: 4,
    hoursAfterCreatedResolved: 24,
    resolverEmail: 'finance.cairo@academy.edu',
    justification: 'تم اعتماد استمارة الصرف وتحويل قيمة التأمين بالكامل وإخطار الطالبة باستلام الإيصال.',
    closureType: ClosureType.StudentConfirmed,
    studentRating: 5,
    studentFeedback: 'شكراً جزيلاً، تم صرف المبلغ بالفعل خلال 24 ساعة وتعامل محترم جداً.',
  },
  {
    ticketNumber: 'TCK-SEED-0036',
    studentName: 'مصطفى رضا علام',
    studentEmail: 'mostafa.reda@sams-student.edu.eg',
    studentPhone: '+201012340036',
    branchCode: 'MNS',
    deptCode: 'STU',
    category: TicketCategory.Administrative,
    priority: TicketPriority.Medium,
    status: TicketStatus.Closed,
    subject: 'إصدار إفادة نجاح مؤقتة للتقديم في تدريب صيفي',
    description: 'أحتاج إفادة نجاح معتمدة ومختومة ببيان تقديرات العام الماضي قبل موعد غلق باب التدريب الصيفي.',
    summary: 'طلب إفادة نجاح مؤقتة بفرع المنصورة.',
    confidence: 0.9,
    hoursAgoCreated: 120,
    hoursAfterCreatedDispatched: 3,
    hoursAfterCreatedResolved: 16,
    resolverEmail: 'staff.mansoura@academy.edu',
    justification: 'تم إصدار الإفادة الرسمية واعتمادها وتسليمها بشباك شؤون الطلاب.',
    closureType: ClosureType.AutoClosed,
  },
  {
    ticketNumber: 'TCK-SEED-0037',
    studentName: 'عبد الرحمن سعيد كامل',
    studentEmail: 'abdelrahman.saeed@sams-student.edu.eg',
    studentPhone: '+201012340037',
    branchCode: 'CAI',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.High,
    status: TicketStatus.Reopened,
    subject: 'عدم تفعيل حساب منصة المحاضرات الإلكترونية للفرقة الثالثة',
    description: 'حسابي على منصة التعليم الإلكتروني مغلق منذ بداية الترم رغم سداد المصروفات ولا أستطيع تحميل المحاضرات أو رفع التكليفات.',
    summary: 'مشكلة تعطل حساب منصة المحاضرات الإلكترونية لطالب بالفرقة الثالثة بفرع القاهرة.',
    confidence: 0.94,
    hoursAgoCreated: 48,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 12,
    resolverEmail: 'staff.cairo@academy.edu',
    justification: 'تم اتخاذ اللازم ومراجعة الحساب.',
    reopenEntries: [
      {
        reopenNumber: 1,
        reason: 'المشكلة لم تُحل مطلقاً! ما زال الحساب يظهر رسالة "الحساب موقوف" عند تسجيل الدخول ولم يتواصل معي أحد.',
        previousResolverEmail: 'staff.cairo@academy.edu',
        previousJustification: 'تم اتخاذ اللازم ومراجعة الحساب.',
        escalatedToCentralHead: false,
        hoursAgoReopened: 6,
      },
    ],
  },
  {
    ticketNumber: 'TCK-SEED-0038',
    studentName: 'سلمى هشام البدري',
    studentEmail: 'salma.hesham@sams-student.edu.eg',
    studentPhone: '+201012340038',
    branchCode: 'ALX',
    deptCode: 'STU',
    category: TicketCategory.Academic,
    priority: TicketPriority.Urgent,
    status: TicketStatus.Reopened,
    subject: 'خطأ متكرر في رصد تقدير مقرر الاقتصاد الجزئي بالشهادة',
    description: 'حصلت على تقدير جيد جداً في كشوف النتيجة المعلنة لكن بيان الدرجات الإلكتروني يظهر تقدير مقبول فقط رغم مراجعتي المتكررة.',
    summary: 'اعتراض متكرر على عدم تصحيح تقدير مقرر الاقتصاد الجزئي بفرع الإسكندرية.',
    confidence: 0.96,
    hoursAgoCreated: 90,
    hoursAfterCreatedDispatched: 2,
    hoursAfterCreatedResolved: 30,
    isEscalatedToCentralHead: true,
    centralEscalationReason:
      'تصعيد تلقائي للإدارة المركزية بعد إعادة فتح الشكوى للمرة الثانية — سبب الطالب: تم إغلاق الشكوى مرتين دون تعديل فعلي للدرجة في قاعدة البيانات.',
    resolverEmail: 'staff.alex@academy.edu',
    justification: 'تمت المراجعة والتعديل وفق الكشوف.',
    reopenEntries: [
      {
        reopenNumber: 1,
        reason: 'راجعت حسابي بعد رسالة الحل والدرجة ما زالت مقبول ولم تتغير إلى جيد جداً.',
        previousResolverEmail: 'staff.alex@academy.edu',
        previousJustification: 'تمت المراجعة وتحديث الكشف.',
        escalatedToCentralHead: false,
        hoursAgoReopened: 36,
      },
      {
        reopenNumber: 2,
        reason: 'تم إغلاق الشكوى للمرة الثانية برد شكلي دون تصحيح فعلي للتقدير على البوابة أو تسليم بيان درجات صحيح.',
        previousResolverEmail: 'staff.alex@academy.edu',
        previousJustification: 'تمت المراجعة والتعديل وفق الكشوف.',
        escalatedToCentralHead: true,
        hoursAgoReopened: 4,
      },
    ],
  },
];

async function seedPortalData() {
  if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') {
    throw new Error(
      'Refusing to run portal demo seeder in production environment (NODE_ENV=production).',
    );
  }

  const mongoUri =
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/sadat-ticketing-service';
  const seedPassword =
    process.env.SEED_DEFAULT_PASSWORD || process.env.SUPER_ADMIN_PASSWORD;

  if (!seedPassword || seedPassword.length < 12) {
    throw new Error(
      'يرجى ضبط SEED_DEFAULT_PASSWORD أو SUPER_ADMIN_PASSWORD في backend/.env بطول 12 حرفاً على الأقل قبل تشغيل الـ Seeder.',
    );
  }

  await mongoose.connect(mongoUri);

  try {
    const db = mongoose.connection.db;
    if (!db) {
      throw new Error('تعذر الاتصال بقاعدة بيانات MongoDB.');
    }

    const branchesCol = db.collection('branches');
    const departmentsCol = db.collection('departments');
    const adminsCol = db.collection('admins');
    const ticketsCol = db.collection('tickets');
    const outboxCol = db.collection('aioutboxjobs');

    const seedNow = new Date();

    // 1. Seed Branches (idempotent by code)
    const branchByCode = new Map<string, { _id: Types.ObjectId; name: string; code: string }>();
    for (const spec of BRANCH_SPECS) {
      const existing = await branchesCol.findOne({ code: spec.code });
      if (existing) {
        branchByCode.set(spec.code, {
          _id: existing._id as Types.ObjectId,
          name: String(existing.name),
          code: String(existing.code),
        });
      } else {
        const branchId = new Types.ObjectId();
        await branchesCol.insertOne({
          _id: branchId,
          name: spec.name,
          code: spec.code,
          isActive: true,
          createdAt: seedNow,
          updatedAt: seedNow,
          __v: 0,
        });
        branchByCode.set(spec.code, {
          _id: branchId,
          name: spec.name,
          code: spec.code,
        });
      }
    }

    // 2. Seed Departments for every Branch (idempotent by branchId + code)
    const deptByKey = new Map<string, { _id: Types.ObjectId; name: string; code: string }>();
    for (const spec of BRANCH_SPECS) {
      const branch = branchByCode.get(spec.code)!;
      for (const tmpl of DEPARTMENT_TEMPLATES) {
        const existing = await departmentsCol.findOne({
          branchId: branch._id,
          code: tmpl.code,
        });

        if (existing) {
          deptByKey.set(`${spec.code}:${tmpl.code}`, {
            _id: existing._id as Types.ObjectId,
            name: String(existing.name),
            code: String(existing.code),
          });
        } else {
          const deptId = new Types.ObjectId();
          await departmentsCol.insertOne({
            _id: deptId,
            name: tmpl.name,
            code: tmpl.code,
            branchId: branch._id,
            isActive: true,
            createdAt: seedNow,
            updatedAt: seedNow,
            __v: 0,
          });
          deptByKey.set(`${spec.code}:${tmpl.code}`, {
            _id: deptId,
            name: tmpl.name,
            code: tmpl.code,
          });
        }
      }
    }

    // 3. Seed Admins across all Roles & all Branches (idempotent by email)
    const sharedHash = await bcrypt.hash(seedPassword, 12);
    const superAdminEmail = (process.env.SUPER_ADMIN_EMAIL || 'admin@academy.edu')
      .trim()
      .toLowerCase();
    const superAdminName = process.env.SUPER_ADMIN_NAME || 'مدير النظام العام';

    const adminSpecs: Array<{
      fullName: string;
      email: string;
      role: AdminRole;
      branchId: Types.ObjectId | null;
      departmentId: Types.ObjectId | null;
    }> = [
      {
        fullName: superAdminName,
        email: superAdminEmail,
        role: AdminRole.SUPER_ADMIN,
        branchId: null,
        departmentId: null,
      },
      {
        fullName: 'أ.د/ لمياء',
        email: 'central.head@academy.edu',
        role: AdminRole.CENTRAL_COMPLAINTS_HEAD,
        branchId: null,
        departmentId: null,
      },
      {
        fullName: 'الأستاذ الدكتور محمد صالح هاشم',
        email: 'president@academy.edu',
        role: AdminRole.ACADEMY_PRESIDENT,
        branchId: null,
        departmentId: null,
      },
    ];

    for (const spec of BRANCH_SPECS) {
      const branch = branchByCode.get(spec.code)!;
      const stuDept = deptByKey.get(`${spec.code}:STU`)!;

      adminSpecs.push({
        fullName: spec.deanName,
        email: `dean.${spec.slug}@academy.edu`,
        role: AdminRole.BRANCH_DEAN,
        branchId: branch._id,
        departmentId: null,
      });

      adminSpecs.push({
        fullName: spec.studentAffairsStaffName,
        email: `staff.${spec.slug}@academy.edu`,
        role: AdminRole.DEPARTMENT_STAFF,
        branchId: branch._id,
        departmentId: stuDept._id,
      });
    }

    // Additional specialized department staff for multi-department testing
    adminSpecs.push(
      {
        fullName: 'أ/ أيمن سعيد المحاسب',
        email: 'finance.cairo@academy.edu',
        role: AdminRole.DEPARTMENT_STAFF,
        branchId: branchByCode.get('CAI')!._id,
        departmentId: deptByKey.get('CAI:FIN')!._id,
      },
      {
        fullName: 'م/ وليد عبد الفتاح خليل',
        email: 'facilities.cairo@academy.edu',
        role: AdminRole.DEPARTMENT_STAFF,
        branchId: branchByCode.get('CAI')!._id,
        departmentId: deptByKey.get('CAI:FAC')!._id,
      },
      {
        fullName: 'أ/ داليا مجدي رضوان',
        email: 'welfare.alex@academy.edu',
        role: AdminRole.DEPARTMENT_STAFF,
        branchId: branchByCode.get('ALX')!._id,
        departmentId: deptByKey.get('ALX:WEL')!._id,
      },
    );

    const adminByEmail = new Map<string, { _id: Types.ObjectId; email: string; role: AdminRole }>();
    let createdAdmins = 0;

    for (const spec of adminSpecs) {
      const existing = await adminsCol.findOne({ email: spec.email });
      if (existing) {
        if (existing.fullName !== spec.fullName) {
          await adminsCol.updateOne(
            { _id: existing._id },
            { $set: { fullName: spec.fullName, updatedAt: seedNow } },
          );
        }
        adminByEmail.set(spec.email, {
          _id: existing._id as Types.ObjectId,
          email: String(existing.email),
          role: existing.role as AdminRole,
        });
      } else {
        const adminId = new Types.ObjectId();
        await adminsCol.insertOne({
          _id: adminId,
          fullName: spec.fullName,
          email: spec.email,
          passwordHash: sharedHash,
          role: spec.role,
          branchId: spec.branchId,
          departmentId: spec.departmentId,
          isActive: true,
          createdAt: seedNow,
          updatedAt: seedNow,
          __v: 0,
        });
        createdAdmins++;
        adminByEmail.set(spec.email, {
          _id: adminId,
          email: spec.email,
          role: spec.role,
        });
      }
    }

    // 4. Seed Realistic Tickets + Completed AI Outbox Jobs (idempotent by ticketNumber)
    const centralHead = adminByEmail.get('central.head@academy.edu')!;
    const nowMs = Date.now();
    let createdTickets = 0;

    for (const spec of TICKET_SPECS) {
      const existingTicket = await ticketsCol.findOne({ ticketNumber: spec.ticketNumber });
      if (existingTicket) {
        continue;
      }

      const branch = branchByCode.get(spec.branchCode)!;
      const dept = deptByKey.get(`${spec.branchCode}:${spec.deptCode}`)!;
      const createdAt = new Date(nowMs - spec.hoursAgoCreated * 60 * 60 * 1000);
      const analyzedAt = new Date(createdAt.getTime() + 2 * 60 * 1000);

      const timeline: Array<{
        action: string;
        note?: string;
        performedBy?: Types.ObjectId | null;
        timestamp: Date;
      }> = [
        {
          action: 'إنشاء الشكوى',
          note: 'تم استلام الشكوى بنجاح وبدء معالجتها آلياً',
          performedBy: null,
          timestamp: createdAt,
        },
        {
          action: 'توليد ملخص الذكاء الاصطناعي',
          note: 'تم استخراج وتلخيص مضمون الشكوى استشارياً بواسطة النموذج الذكي الأول',
          performedBy: null,
          timestamp: analyzedAt,
        },
        {
          action: 'توصية التوجيه الاستشاري الذكي',
          note: `توصية التوجيه: ${branch.name} / ${dept.name} (نسبة الثقة: ${(spec.confidence * 100).toFixed(1)}%)`,
          performedBy: null,
          timestamp: analyzedAt,
        },
      ];

      let routing: Record<string, unknown> = {
        assignedBranchId: null,
        assignedDepartmentId: null,
        dispatchedBy: null,
        dispatchedAt: null,
        isEscalatedToPresident: false,
      };
      let resolution: Record<string, unknown> = {};
      let updatedAt = analyzedAt;

      if (spec.hoursAfterCreatedDispatched !== undefined) {
        const dispatchedAt = new Date(
          createdAt.getTime() + spec.hoursAfterCreatedDispatched * 60 * 60 * 1000,
        );
        updatedAt = dispatchedAt;

        if (spec.isEscalatedToPresident) {
          routing = {
            assignedBranchId: branch._id,
            assignedDepartmentId: dept._id,
            dispatchedBy: centralHead._id,
            dispatchedAt,
            isEscalatedToPresident: true,
            escalationReason: spec.escalationReason,
          };
          timeline.push({
            action: 'تصعيد الشكوى لرئيس الأكاديمية',
            note: `سبب التصعيد: ${spec.escalationReason} • الأولوية المعتمدة: ${spec.priority}`,
            performedBy: centralHead._id,
            timestamp: dispatchedAt,
          });
        } else {
          routing = {
            assignedBranchId: branch._id,
            assignedDepartmentId: dept._id,
            dispatchedBy: centralHead._id,
            dispatchedAt,
            isEscalatedToPresident: false,
            isEscalatedToCentralHead: Boolean(spec.isEscalatedToCentralHead),
            ...(spec.centralEscalationReason
              ? {
                  centralEscalationReason: spec.centralEscalationReason,
                  centralEscalatedAt: new Date(nowMs - 4 * 60 * 60 * 1000),
                }
              : {}),
          };
          timeline.push({
            action: 'توجيه الشكوى للفرع المختص',
            note: `${spec.dispatchNote || 'تم توجيه الشكوى رسمياً إلى الفرع والقسم المعني'} • الأولوية المعتمدة: ${spec.priority}`,
            performedBy: centralHead._id,
            timestamp: dispatchedAt,
          });
        }
      }

      if (
        spec.hoursAfterCreatedResolved !== undefined &&
        spec.resolverEmail &&
        spec.justification
      ) {
        const resolvedAt = new Date(
          createdAt.getTime() + spec.hoursAfterCreatedResolved * 60 * 60 * 1000,
        );
        const resolver = adminByEmail.get(spec.resolverEmail)!;
        updatedAt = resolvedAt;

        const confirmationDeadline =
          spec.status === TicketStatus.Resolved
            ? new Date(
                nowMs + (spec.confirmationWindowHoursLeft ?? 72) * 60 * 60 * 1000,
              )
            : null;
        const closedAt =
          spec.status === TicketStatus.Closed
            ? new Date(resolvedAt.getTime() + 12 * 60 * 60 * 1000)
            : null;

        resolution = {
          justification: spec.justification,
          resolvedBy: resolver._id,
          resolvedAt,
          confirmationDeadline,
          closedAt,
          closureType: spec.closureType ?? null,
          studentRating: spec.studentRating ?? null,
          ...(spec.studentFeedback ? { studentFeedback: spec.studentFeedback } : {}),
        };

        timeline.push({
          action:
            spec.status === TicketStatus.Rejected
              ? 'رفض الشكوى رسمياً'
              : 'اعتماد حل الشكوى (بانتظار تأكيد الطالب)',
          note: `القرار: ${spec.justification}`,
          performedBy: resolver._id,
          timestamp: resolvedAt,
        });

        if (spec.status === TicketStatus.Closed && closedAt) {
          updatedAt = closedAt;
          timeline.push({
            action:
              spec.closureType === ClosureType.StudentConfirmed
                ? 'تأكيد الطالب لحل الشكوى وإغلاقها نهائياً'
                : 'إغلاق تلقائي للشكوى',
            note:
              spec.closureType === ClosureType.StudentConfirmed
                ? `تقييم الطالب: ${spec.studentRating ?? 5}/5 نجوم${spec.studentFeedback ? ` • ملاحظة: ${spec.studentFeedback}` : ''}`
                : 'تم الإغلاق النهائي تلقائياً لانقضاء مهلة تأكيد الطالب (72 ساعة)',
            performedBy: null,
            timestamp: closedAt,
          });
        }
      }

      const reopenHistory = (spec.reopenEntries || []).map((entry) => {
        const prevAdmin = adminByEmail.get(entry.previousResolverEmail);
        const reopenedAt = new Date(nowMs - entry.hoursAgoReopened * 60 * 60 * 1000);
        updatedAt = reopenedAt;
        timeline.push({
          action: entry.escalatedToCentralHead
            ? 'إعادة فتح الشكوى وتصعيدها تلقائياً للإدارة المركزية (المرة الثانية - الحد الأقصى)'
            : 'إعادة فتح الشكوى بواسطة الطالب (المرة الأولى)',
          note: `سبب الاعتراض: ${entry.reason}`,
          performedBy: null,
          timestamp: reopenedAt,
        });
        return {
          reason: entry.reason,
          previousResolvedBy: prevAdmin ? prevAdmin._id : null,
          previousJustification: entry.previousJustification,
          previousResolvedAt: new Date(reopenedAt.getTime() - 6 * 60 * 60 * 1000),
          reopenNumber: entry.reopenNumber,
          escalatedToCentralHead: entry.escalatedToCentralHead,
          reopenedAt,
        };
      });

      const ticketId = new Types.ObjectId();
      await ticketsCol.insertOne({
        _id: ticketId,
        ticketNumber: spec.ticketNumber,
        studentName: spec.studentName,
        studentEmail: spec.studentEmail,
        studentPhone: spec.studentPhone,
        subject: spec.subject,
        description: spec.description,
        category: spec.category,
        priority: spec.priority,
        status: spec.status,
        branch: branch.name,
        branchId: branch._id,
        aiAnalysis: {
          summary: spec.summary,
          recommendedBranch: branch.name,
          recommendedDepartment: dept.name,
          confidence: spec.confidence,
          analyzedAt,
        },
        routing,
        resolution,
        reopenCount: reopenHistory.length,
        reopenHistory,
        timeline,
        createdAt,
        updatedAt,
        __v: 0,
      });

      // Mark AI outbox jobs as COMPLETED so reconciliation worker does not re-queue seeded tickets
      for (const modelType of [AiModelType.SUMMARIZE, AiModelType.CLASSIFY_ROUTE]) {
        const idempotencyKey = `${ticketId.toString()}_${modelType}`;
        await outboxCol.updateOne(
          { idempotencyKey },
          {
            $setOnInsert: {
              idempotencyKey,
              ticketId,
              modelType,
              status: TaskProcessingStatus.COMPLETED,
              attempts: 1,
              nextRunAt: analyzedAt,
              lockToken: null,
              lockedAt: null,
              errorHistory: [],
              createdAt: analyzedAt,
              updatedAt: analyzedAt,
              __v: 0,
            },
          },
          { upsert: true },
        );
      }

      createdTickets++;
    }

    console.log('=== SAMS Portal Seed Complete ===');
    console.log(`Branches ensured: ${branchByCode.size}`);
    console.log(`Departments ensured: ${deptByKey.size}`);
    console.log(`Admins created now: ${createdAdmins} (total ensured: ${adminByEmail.size})`);
    console.log(`Tickets created now: ${createdTickets} (total seed specs: ${TICKET_SPECS.length})`);
  } finally {
    await mongoose.disconnect();
  }
}

seedPortalData().catch((error) => {
  console.error('فشل حقن البيانات التجريبية:', error.message);
  process.exitCode = 1;
});
