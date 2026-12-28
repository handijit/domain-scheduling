// Every sentence the module shows a user, in Turkish, in one place. A program replaces any of
// them through the service's `texts` (a partial copy of each group). `{name}` marks a value
// filled in.

const SCHEDULING_TEXTS = {
  errors: {
    invalid: "Kayıt kaydedilemedi: işaretli alanları düzeltin.",
    notFound: "{record} bulunamadı.",
    unknownKind: "“{kind}” kaynak türü tanımlı değil.",
    resolverRequired:
      "“{kind}” türündeki kaynağın adedini okuyacak bağlantı kurulmamış.",
    subjectNotFound: "Kaynağın bağlı olduğu kayıt bulunamadı.",
    noResource: "Bu kişi planda yok; önce onu plana ekleyin.",
    conflict: "{message}",
    outsideHolidayCalendar:
      "{date} için resmî tatil takvimi yok; tarih {from} ile {to} arasında olmalı.",
    calendarExists: "Bu şubenin çalışma takvimi zaten var.",
    notCancellable: "Bu kayıt iptal edilemez; durumu: {status}.",
    notCancelled: "Bu kayıt iptal edilmiş değil; geri açılacak bir şey yok.",
    sessionCancelled: "İptal edilmiş seansta bu işlem yapılamaz.",
    attendanceClosed: "Bu seansın yoklaması zaten kapatıldı.",
    attendanceNotClosed: "Bu seansın yoklaması kapatılmamış.",
    hasAttendance: "Katılımcısı olan seans silinemez; iptal edin.",
    pastDay: "{date} geçmiş bir gün. Yine de bu güne yazılsın mı?",
    alreadyEnrolled: "Bu kişi bu seansta zaten var.",
    noOffer: "Bu kişiye açık bir teklif yok.",
    offerExpired: "Teklifin süresi doldu.",
    tooManyOccurrences:
      "Bir seferde en çok {max} seans yazılır; bitiş tarihini öne alın.",
  },
  records: {
    resource: "Kaynak",
    availability: "Uygunluk kaydı",
    calendar: "Çalışma takvimi",
    exception: "Takvim günü",
    appointment: "Randevu",
    session: "Seans",
    series: "Tekrarlayan seans",
    plan: "Plan kaydı",
    attendance: "Katılım",
  },
  fields: {
    required: "Bu alan zorunlu.",
    tooLong: "En çok {max} karakter yazılabilir.",
    invalid: "Geçerli bir değer seçin.",
    date: "Tarihi GG.AA.YYYY biçiminde girin.",
    time: "Saati SS:DD biçiminde girin.",
    wallTime: "Tarih ve saati birlikte girin.",
    endBeforeStart: "Bitiş başlangıçtan sonra olmalı.",
    tooLongDuration: "Süre en çok {max} dakika olabilir.",
    tooLongStretch: "Başlangıçla bitiş arası en çok {max} gün olabilir.",
    wholeNumber: "{min} ile {max} arasında bir tam sayı girin.",
    weekdayOrDate:
      "Haftanın bir gününü ya da bir tarih seçin, ikisini birden değil.",
    resources: "En az bir kaynak seçin; bir kaynak bir kez seçilir.",
    rangeTooLong: "Aralık en çok {max} gün olabilir.",
    reasonRequired: "Gerekçeyi yazın.",
    timeRequired: "Seansın başlama saati kuralda olmalı.",
    untilRequired: "Kuralın bitişi yoksa son tarihi girin.",
    notMarkable: "Yoklamada bu durum seçilemez.",
    unknownSessionKind: "Bu seans türü tanımlı değil.",
    groupEntries: "En çok {max} adım kaydedilebilir.",
    slotSteps: "En az bir kaynak isteyen adımları girin.",
    slotNeed: "Adımın kaynağını, türünü ya da yetkinliğini seçin.",
    slotGrid: "Aralık bir günü tam bölmeli (5, 10, 15, 30 dakika gibi).",
  },
  conflicts: {
    overlap: "{resource} bu saatte dolu: {what}.",
    capacity:
      "{resource} için aynı anda en çok {capacity} birim kullanılabilir; bu kayıtla {used} olur: {what}.",
    unavailable: "{resource} {when} uygun değil.",
    closed: "{resource} için {when} çalışma saatleri dışında ya da tatil.",
    out_of_service: "{resource} arızalı; hizmette değil.",
    constraint: "{resource} bu kayıt için uygun değil: {reason}",
    more: "Başka {count} çakışma daha var.",
  },
};

/** The module's texts. */
type SchedulingTexts = typeof SCHEDULING_TEXTS;

/** A program's replacements: any sentence of any group. */
type SchedulingTextOverrides = {
  [Group in keyof SchedulingTexts]?: Partial<SchedulingTexts[Group]>;
};

export { SCHEDULING_TEXTS };
export type { SchedulingTextOverrides, SchedulingTexts };
