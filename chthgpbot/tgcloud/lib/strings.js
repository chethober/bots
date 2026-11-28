// User-facing strings, translated into the supported locales. Everything is shown in HTML
// messages: a string must not contain a bare < > or & (names and titles are escaped by the code
// that fills the {placeholders}). Keys named err_<code> are the `error.code` of parse.js and
// split.js; btn_* are button labels.

import { makeT } from './i18n.js';
import { coreStrings } from './strings_core.js';
import { crewStrings } from './strings_crew.js';
import { modStrings } from './strings_mod.js';

const strings = {
  // --- home, help, about, language -----------------------------------------------
  welcome: {
    en: '👋 Hi {name}!', fa: '👋 سلام {name}!', ar: '👋 مرحبًا {name}!', ru: '👋 Привет, {name}!', es: '👋 ¡Hola, {name}!',
  },


  choose_language: {
    en: '🌐 Choose your language:', fa: '🌐 زبانت رو انتخاب کن:', ar: '🌐 اختر لغتك:', ru: '🌐 Выбери язык:', es: '🌐 Elige tu idioma:',
  },
  choose_pool_language: {
    en: '🌐 Choose the language of this group\'s pool:', fa: '🌐 زبان صندوق این گروه رو انتخاب کن:',
    ar: '🌐 اختر لغة صندوق هذه المجموعة:', ru: '🌐 Выбери язык общего счёта этой группы:', es: '🌐 Elige el idioma del fondo de este grupo:',
  },
  pool_language_set: {
    en: '✅ The pool now speaks English.', fa: '✅ صندوق از حالا فارسی حرف می‌زنه.', ar: '✅ صندوق المجموعة يتحدث العربية الآن.',
    ru: '✅ Общий счёт теперь говорит по-русски.', es: '✅ El fondo ahora habla español.',
  },
  btn_add_group: {
    en: '➕ Add me to a group', fa: '➕ منو به گروه اضافه کن', ar: '➕ أضفني إلى مجموعة', ru: '➕ Добавить в группу', es: '➕ Añádeme a un grupo',
  },
  group_only: {
    en: 'I work in groups: add me to a group and use my commands there (see /help).',
    fa: 'من توی گروه‌ها کار می‌کنم: منو به یه گروه اضافه کن و دستورهام رو اونجا بزن (/help).',
    ar: 'أعمل في المجموعات: أضفني إلى مجموعة واستخدم أوامري هناك (/help).',
    ru: 'Я работаю в группах: добавь меня в группу и используй мои команды там (/help).',
    es: 'Trabajo en grupos: añádeme a un grupo y usa mis comandos allí (/help).',
  },

  // --- the private chat: your balances --------------------------------------------
  my_none: {
    en: 'You are not in any pool yet. Add me to a group and send /join there.',
    fa: 'هنوز توی هیچ صندوقی نیستی. منو به یه گروه اضافه کن و اونجا /join بفرست.',
    ar: 'لست في أي صندوق بعد. أضفني إلى مجموعة وأرسل /join هناك.',
    ru: 'Ты пока не состоишь ни в одном общем счёте. Добавь меня в группу и отправь там /join.',
    es: 'Aún no estás en ningún fondo. Añádeme a un grupo y envía /join allí.',
  },
  my_title: {
    en: '💰 <b>Your balances</b>\n\nTap a group to see its details.',
    fa: '💰 <b>تراز تو</b>\n\nروی یه گروه بزن تا جزئیاتش رو ببینی.',
    ar: '💰 <b>أرصدتك</b>\n\nاضغط على مجموعة لعرض تفاصيلها.',
    ru: '💰 <b>Твои балансы</b>\n\nНажми на группу, чтобы увидеть подробности.',
    es: '💰 <b>Tus saldos</b>\n\nToca un grupo para ver los detalles.',
  },
  bal_owed: {
    en: 'you are owed {amount}', fa: 'طلبکاری: {amount}', ar: 'لك {amount}', ru: 'тебе должны {amount}', es: 'te deben {amount}',
  },
  bal_owes: {
    en: 'you owe {amount}', fa: 'بدهکاری: {amount}', ar: 'عليك {amount}', ru: 'ты должен(на) {amount}', es: 'debes {amount}',
  },
  bal_even: {
    en: 'all settled', fa: 'تسویه‌ای', ar: 'مُسوّى', ru: 'всё улажено', es: 'todo saldado',
  },
  not_in_pool: {
    en: 'You are not in that pool.', fa: 'تو عضو اون صندوق نیستی.', ar: 'لست عضوًا في ذلك الصندوق.',
    ru: 'Ты не состоишь в этом общем счёте.', es: 'No estás en ese fondo.',
  },
  btn_back_list: {
    en: '« My groups', fa: '« گروه‌های من', ar: '« مجموعاتي', ru: '« Мои группы', es: '« Mis grupos',
  },

  // --- the group: welcome, join, leave, members -------------------------------------

  btn_join: {
    en: '➕ Join', fa: '➕ پیوستن', ar: '➕ انضمام', ru: '➕ Вступить', es: '➕ Unirme',
  },
  joined: {
    en: '✅ {name} joined the pool ({n} in).', fa: '✅ {name} به صندوق پیوست ({n} نفر).', ar: '✅ انضم {name} إلى الصندوق ({n}).',
    ru: '✅ {name} в общем счёте (всего {n}).', es: '✅ {name} se unió al fondo ({n} dentro).',
  },
  already_in: {
    en: '✅ {name}, you are already in the pool.', fa: '✅ {name}، تو الان هم عضو صندوقی.', ar: '✅ {name}، أنت في الصندوق بالفعل.',
    ru: '✅ {name}, ты уже в общем счёте.', es: '✅ {name}, ya estás en el fondo.',
  },
  pool_full: {
    en: '⚠️ The pool is full ({max} people).', fa: '⚠️ صندوق پر شده ({max} نفر).', ar: '⚠️ الصندوق ممتلئ ({max} شخصًا).',
    ru: '⚠️ Общий счёт заполнен ({max} человек).', es: '⚠️ El fondo está lleno ({max} personas).',
  },
  left_pool: {
    en: '👋 {name} left the pool. Their balance stays until it is settled.',
    fa: '👋 {name} از صندوق رفت. تراز او تا تسویه باقی می‌مونه.',
    ar: '👋 غادر {name} الصندوق. يبقى رصيده حتى التسوية.',
    ru: '👋 {name} вышел(а) из общего счёта. Баланс остаётся до расчёта.',
    es: '👋 {name} salió del fondo. Su saldo se mantiene hasta saldarlo.',
  },
  not_in_pool_leave: {
    en: 'You are not in the pool.', fa: 'تو عضو صندوق نیستی.', ar: 'لست في الصندوق.', ru: 'Ты не в общем счёте.', es: 'No estás en el fondo.',
  },
  members_title: {
    en: '👥 <b>Members</b> ({n})', fa: '👥 <b>اعضا</b> ({n})', ar: '👥 <b>الأعضاء</b> ({n})', ru: '👥 <b>Участники</b> ({n})', es: '👥 <b>Miembros</b> ({n})',
  },
  members_none: {
    en: 'Nobody has joined yet: send /join.', fa: 'هنوز کسی عضو نشده: /join بفرست.', ar: 'لم ينضم أحد بعد: أرسل /join.',
    ru: 'Пока никто не вступил: отправь /join.', es: 'Nadie se ha unido aún: envía /join.',
  },

  // --- expenses -----------------------------------------------------------------------
  untitled: {
    en: 'Expense', fa: 'خرج', ar: 'مصروف', ru: 'Расход', es: 'Gasto',
  },
  expense_added: {
    en: '✅ <b>#{no}</b> {title}\n{amount} paid by {payer}\n{split}',
    fa: '✅ <b>#{no}</b> {title}\n{amount} پرداخت {payer}\n{split}',
    ar: '✅ <b>#{no}</b> {title}\n{amount} دفعها {payer}\n{split}',
    ru: '✅ <b>#{no}</b> {title}\n{amount}, платил(а) {payer}\n{split}',
    es: '✅ <b>#{no}</b> {title}\n{amount} pagó {payer}\n{split}',
  },
  split_each: {
    en: '👥 {n} people, {each} each', fa: '👥 {n} نفر، هر نفر {each}', ar: '👥 {n} أشخاص، {each} لكل شخص',
    ru: '👥 {n} чел., по {each}', es: '👥 {n} personas, {each} cada una',
  },
  split_list: {
    en: '👥 {list}', fa: '👥 {list}', ar: '👥 {list}', ru: '👥 {list}', es: '👥 {list}',
  },
  settle_added: {
    en: '💸 <b>#{no}</b> {from} paid {to} {amount}', fa: '💸 <b>#{no}</b> {from} به {to} مبلغ {amount} پرداخت کرد',
    ar: '💸 <b>#{no}</b> دفع {from} إلى {to} مبلغ {amount}', ru: '💸 <b>#{no}</b> {from} заплатил(а) {to} {amount}',
    es: '💸 <b>#{no}</b> {from} pagó a {to} {amount}',
  },
  btn_undo: {
    en: '↩️ Undo', fa: '↩️ برگردان', ar: '↩️ تراجع', ru: '↩️ Отменить', es: '↩️ Deshacer',
  },
  btn_restore: {
    en: '↪️ Restore', fa: '↪️ بازگردانی', ar: '↪️ استعادة', ru: '↪️ Вернуть', es: '↪️ Recuperar',
  },
  undone: {
    en: '↩️ <b>#{no}</b> undone: {what}', fa: '↩️ <b>#{no}</b> برگردانده شد: {what}', ar: '↩️ تم التراجع عن <b>#{no}</b>: {what}',
    ru: '↩️ <b>#{no}</b> отменён: {what}', es: '↩️ <b>#{no}</b> deshecho: {what}',
  },
  restored: {
    en: '↪️ <b>#{no}</b> is back: {what}', fa: '↪️ <b>#{no}</b> برگشت: {what}', ar: '↪️ عاد <b>#{no}</b>: {what}',
    ru: '↪️ <b>#{no}</b> возвращён: {what}', es: '↪️ <b>#{no}</b> recuperado: {what}',
  },
  undone_toast: {
    en: '↩️ #{no} undone', fa: '↩️ #{no} برگردانده شد', ar: '↩️ تم التراجع عن #{no}', ru: '↩️ #{no} отменён', es: '↩️ #{no} deshecho',
  },
  undo_none: {
    en: 'Nothing to undo.', fa: 'چیزی برای برگردوندن نیست.', ar: 'لا شيء للتراجع عنه.', ru: 'Нечего отменять.', es: 'Nada que deshacer.',
  },
  undo_missing: {
    en: 'There is no expense #{no}.', fa: 'خرجی با شمارهٔ {no} وجود نداره.', ar: 'لا يوجد مصروف #{no}.',
    ru: 'Расхода №{no} нет.', es: 'No existe el gasto n.º {no}.',
  },
  undo_already: {
    en: '#{no} is already undone.', fa: '#{no} قبلاً برگردانده شده.', ar: '#{no} تم التراجع عنه بالفعل.',
    ru: '№{no} уже отменён.', es: 'El n.º {no} ya está deshecho.',
  },
  restore_not_undone: {
    en: '#{no} is not undone.', fa: '#{no} برگردانده نشده.', ar: '#{no} لم يتم التراجع عنه.',
    ru: '№{no} не отменён.', es: 'El n.º {no} no está deshecho.',
  },
  undo_denied: {
    en: 'Only whoever added it, the payer or a group admin can change #{no}.',
    fa: 'فقط کسی که ثبتش کرده، پرداخت‌کننده یا مدیر گروه می‌تونه #{no} رو تغییر بده.',
    ar: 'فقط من أضافه أو الدافع أو مشرف المجموعة يمكنه تغيير #{no}.',
    ru: 'Изменить №{no} может тот, кто его добавил, плательщик или админ группы.',
    es: 'Solo quien lo añadió, quien pagó o un admin del grupo puede cambiar el n.º {no}.',
  },
  history_title: {
    en: '🧾 <b>{pool}</b>: recent expenses', fa: '🧾 <b>{pool}</b>: خرج‌های اخیر', ar: '🧾 <b>{pool}</b>: آخر المصاريف',
    ru: '🧾 <b>{pool}</b>: последние расходы', es: '🧾 <b>{pool}</b>: gastos recientes',
  },
  history_empty: {
    en: 'No expenses yet. Add one: /add 60 Dinner', fa: 'هنوز خرجی ثبت نشده. یکی اضافه کن: /add 60 شام',
    ar: 'لا مصاريف بعد. أضف واحدًا: /add 60 عشاء', ru: 'Расходов пока нет. Добавь: /add 60 Ужин', es: 'Aún no hay gastos. Añade uno: /add 60 Cena',
  },
  history_row: {
    en: '<b>#{no}</b> {title}: {amount} by {payer}', fa: '<b>#{no}</b> {title}: {amount} توسط {payer}', ar: '<b>#{no}</b> {title}: {amount} بواسطة {payer}',
    ru: '<b>№{no}</b> {title}: {amount}, {payer}', es: '<b>n.º {no}</b> {title}: {amount}, {payer}',
  },
  history_settle_row: {
    en: '<b>#{no}</b> 💸 {from} → {to}: {amount}', fa: '<b>#{no}</b> 💸 {from} ← {to}: {amount}', ar: '<b>#{no}</b> 💸 {from} → {to}: {amount}',
    ru: '<b>№{no}</b> 💸 {from} → {to}: {amount}', es: '<b>n.º {no}</b> 💸 {from} → {to}: {amount}',
  },

  // --- the expense card ---------------------------------------------------------------
  card_title: {
    en: '🧾 <b>New expense</b>', fa: '🧾 <b>خرج جدید</b>', ar: '🧾 <b>مصروف جديد</b>', ru: '🧾 <b>Новый расход</b>', es: '🧾 <b>Nuevo gasto</b>',
  },
  card_body: {
    en: '{title}<b>{amount}</b>\n💳 Paid by {payer}', fa: '{title}<b>{amount}</b>\n💳 پرداخت‌کننده: {payer}',
    ar: '{title}<b>{amount}</b>\n💳 الدافع: {payer}', ru: '{title}<b>{amount}</b>\n💳 Платил(а): {payer}', es: '{title}<b>{amount}</b>\n💳 Pagó: {payer}',
  },
  card_split_all: {
    en: '👥 Split equally between everyone ({n})', fa: '👥 تقسیم مساوی بین همه ({n} نفر)',
    ar: '👥 تقسيم بالتساوي بين الجميع ({n})', ru: '👥 Поровну между всеми ({n})', es: '👥 A partes iguales entre todos ({n})',
  },
  card_pick_prompt: {
    en: 'Tap the people who share this expense, then Done.', fa: 'افرادی که توی این خرج شریکن رو بزن، بعد تأیید.',
    ar: 'اضغط على الأشخاص المشاركين في هذا المصروف ثم تم.', ru: 'Нажми на тех, кто делит этот расход, затем «Готово».', es: 'Toca a quienes comparten este gasto y luego Listo.',
  },
  card_payer_prompt: {
    en: '💳 Who paid?', fa: '💳 کی پرداخت کرده؟', ar: '💳 من دفع؟', ru: '💳 Кто платил?', es: '💳 ¿Quién pagó?',
  },
  card_custom_prompt: {
    en: '⚖️ Reply to this message with each person\'s share:\n\n{list}\n\nAmounts: @ann=30 @bob=20\nPercent: @ann=40% @bob=60%\nParts: @ann=2x @bob=1x\n\nNo @username? Use the numbers: #1=30 #2=20. One amount may be left out: it gets the rest.',
    fa: '⚖️ به این پیام جواب بده و سهم هر نفر رو بنویس:\n\n{list}\n\nمبلغ: @ann=30 @bob=20\nدرصد: @ann=40% @bob=60%\nسهم: @ann=2x @bob=1x\n\n@username نداره؟ از شماره‌ها استفاده کن: #1=30 #2=20. یکی از مبلغ‌ها رو می‌شه خالی گذاشت: باقی‌مونده بهش می‌رسه.',
    ar: '⚖️ رُدّ على هذه الرسالة بحصة كل شخص:\n\n{list}\n\nمبالغ: @ann=30 @bob=20\nنسب: @ann=40% @bob=60%\nحصص: @ann=2x @bob=1x\n\nبدون @username؟ استخدم الأرقام: #1=30 #2=20. يمكن ترك مبلغ واحد فارغًا: يأخذ الباقي.',
    ru: '⚖️ Ответь на это сообщение, указав долю каждого:\n\n{list}\n\nСуммы: @ann=30 @bob=20\nПроценты: @ann=40% @bob=60%\nДоли: @ann=2x @bob=1x\n\nНет @username? Используй номера: #1=30 #2=20. Одну сумму можно пропустить: ей достанется остаток.',
    es: '⚖️ Responde a este mensaje con la parte de cada persona:\n\n{list}\n\nImportes: @ann=30 @bob=20\nPorcentajes: @ann=40% @bob=60%\nPartes: @ann=2x @bob=1x\n\n¿Sin @username? Usa los números: #1=30 #2=20. Puedes dejar un importe sin valor: recibe el resto.',
  },
  btn_equal: {
    en: '✅ Split equally', fa: '✅ تقسیم مساوی', ar: '✅ تقسيم بالتساوي', ru: '✅ Поровну', es: '✅ A partes iguales',
  },
  btn_pick: {
    en: '👥 Choose people', fa: '👥 انتخاب افراد', ar: '👥 اختيار الأشخاص', ru: '👥 Выбрать людей', es: '👥 Elegir personas',
  },
  btn_custom: {
    en: '⚖️ Custom shares', fa: '⚖️ سهم دلخواه', ar: '⚖️ حصص مخصصة', ru: '⚖️ Свои доли', es: '⚖️ Partes a medida',
  },
  btn_payer: {
    en: '💳 Paid by {name}', fa: '💳 پرداخت‌کننده: {name}', ar: '💳 الدافع: {name}', ru: '💳 Платил(а): {name}', es: '💳 Pagó: {name}',
  },
  btn_done: {
    en: '✅ Done ({n})', fa: '✅ تأیید ({n})', ar: '✅ تم ({n})', ru: '✅ Готово ({n})', es: '✅ Listo ({n})',
  },
  btn_cancel: {
    en: '✖️ Cancel', fa: '✖️ لغو', ar: '✖️ إلغاء', ru: '✖️ Отмена', es: '✖️ Cancelar',
  },
  btn_back: {
    en: '« Back', fa: '« برگشت', ar: '« رجوع', ru: '« Назад', es: '« Atrás',
  },
  card_cancelled: {
    en: '✖️ Cancelled.', fa: '✖️ لغو شد.', ar: '✖️ أُلغي.', ru: '✖️ Отменено.', es: '✖️ Cancelado.',
  },
  card_closed: {
    en: 'This card is closed.', fa: 'این کارت بسته شده.', ar: 'هذه البطاقة مغلقة.', ru: 'Эта карточка закрыта.', es: 'Esta tarjeta está cerrada.',
  },
  card_not_yours: {
    en: 'Only {name} can change this card.', fa: 'فقط {name} می‌تونه این کارت رو تغییر بده.', ar: 'فقط {name} يمكنه تغيير هذه البطاقة.',
    ru: 'Менять эту карточку может только {name}.', es: 'Solo {name} puede cambiar esta tarjeta.',
  },
  card_pick_none: {
    en: 'Choose at least one person.', fa: 'حداقل یک نفر رو انتخاب کن.', ar: 'اختر شخصًا واحدًا على الأقل.',
    ru: 'Выбери хотя бы одного человека.', es: 'Elige al menos a una persona.',
  },

  // --- balances and settling ----------------------------------------------------------
  balance_title: {
    en: '💰 <b>{pool}</b>: balances', fa: '💰 <b>{pool}</b>: تراز', ar: '💰 <b>{pool}</b>: الأرصدة', ru: '💰 <b>{pool}</b>: балансы', es: '💰 <b>{pool}</b>: saldos',
  },
  balance_none: {
    en: 'No expenses yet. Add one: /add 60 Dinner', fa: 'هنوز خرجی ثبت نشده. یکی اضافه کن: /add 60 شام',
    ar: 'لا مصاريف بعد. أضف واحدًا: /add 60 عشاء', ru: 'Расходов пока нет. Добавь: /add 60 Ужин', es: 'Aún no hay gastos. Añade uno: /add 60 Cena',
  },
  balance_to_settle: {
    en: '💸 <b>To settle up</b>', fa: '💸 <b>برای تسویه</b>', ar: '💸 <b>للتسوية</b>', ru: '💸 <b>Чтобы расквитаться</b>', es: '💸 <b>Para saldar</b>',
  },
  balance_direct: {
    en: '👥 <b>Who owes whom</b>', fa: '👥 <b>کی به کی بدهکاره</b>', ar: '👥 <b>من يدين لمن</b>', ru: '👥 <b>Кто кому должен</b>', es: '👥 <b>Quién debe a quién</b>',
  },
  balance_even: {
    en: '✅ Everyone is settled up.', fa: '✅ همه تسویه کردن.', ar: '✅ الجميع مُسوّون.', ru: '✅ Все в расчёте.', es: '✅ Todos están saldados.',
  },
  balance_count: {
    en: '{n} expenses and payments', fa: '{n} خرج و پرداخت', ar: '{n} مصاريف ودفعات', ru: 'расходов и платежей: {n}', es: '{n} gastos y pagos',
  },
  btn_simple: {
    en: '✨ Fewest payments', fa: '✨ کمترین پرداخت', ar: '✨ أقل دفعات', ru: '✨ Минимум переводов', es: '✨ Menos pagos',
  },
  btn_direct: {
    en: '👥 Pair by pair', fa: '👥 دو‌به‌دو', ar: '👥 ثنائي', ru: '👥 По парам', es: '👥 Por parejas',
  },
  btn_refresh: {
    en: '🔄 Refresh', fa: '🔄 تازه‌سازی', ar: '🔄 تحديث', ru: '🔄 Обновить', es: '🔄 Actualizar',
  },
  btn_pay: {
    en: '💸 {from} → {to} {amount}', fa: '💸 {from} ← {to} {amount}', ar: '💸 {from} → {to} {amount}', ru: '💸 {from} → {to} {amount}', es: '💸 {from} → {to} {amount}',
  },
  pay_not_yours: {
    en: 'Only {from} or {to} can mark this payment.', fa: 'فقط {from} یا {to} می‌تونه این پرداخت رو ثبت کنه.',
    ar: 'فقط {from} أو {to} يمكنه تسجيل هذه الدفعة.', ru: 'Отметить этот платёж может только {from} или {to}.', es: 'Solo {from} o {to} puede marcar este pago.',
  },
  pay_stale: {
    en: 'That payment is out of date: check /balance.', fa: 'این پرداخت قدیمی شده: /balance رو ببین.',
    ar: 'هذه الدفعة قديمة: تحقق من /balance.', ru: 'Этот платёж устарел: загляни в /balance.', es: 'Ese pago está desactualizado: mira /balance.',
  },

  // --- settings -----------------------------------------------------------------------
  currency_show: {
    en: '💱 Currency: {currency}\nChange it with /currency EUR (a short code or symbol).', fa: '💱 واحد پول: {currency}\nبا /currency EUR عوضش کن (یه کد کوتاه یا نماد).',
    ar: '💱 العملة: {currency}\nغيّرها بـ /currency EUR (رمز قصير أو علامة).', ru: '💱 Валюта: {currency}\nИзмени командой /currency EUR (короткий код или символ).',
    es: '💱 Moneda: {currency}\nCámbiala con /currency EUR (un código corto o símbolo).',
  },
  currency_none: {
    en: 'none', fa: 'بدون', ar: 'بدون', ru: 'нет', es: 'ninguna',
  },
  currency_set: {
    en: '✅ Currency: {currency}', fa: '✅ واحد پول: {currency}', ar: '✅ العملة: {currency}', ru: '✅ Валюта: {currency}', es: '✅ Moneda: {currency}',
  },
  err_currency: {
    en: 'Use a short code or symbol, like EUR, USD or €.', fa: 'یه کد کوتاه یا نماد بنویس، مثل EUR، USD یا €.',
    ar: 'استخدم رمزًا قصيرًا أو علامة، مثل EUR أو USD أو €.', ru: 'Используй короткий код или символ, например EUR, USD или €.', es: 'Usa un código corto o símbolo, como EUR, USD o €.',
  },
  err_currency_locked: {
    en: 'This pool already counts with {decimals} decimals, so pick a currency that does too.', fa: 'این صندوق از قبل با {decimals} رقم اعشار حساب می‌کنه، پس واحدی بذار که همین‌قدر اعشار داشته باشه.',
    ar: 'هذا الصندوق يحسب بالفعل بـ {decimals} خانات عشرية، فاختر عملة بالعدد نفسه.', ru: 'Этот счёт уже ведётся с {decimals} знаками после запятой, выбери валюту с таким же числом.',
    es: 'Este fondo ya cuenta con {decimals} decimales, elige una moneda que use los mismos.',
  },
  err_admin_only: {
    en: 'Only group admins can do this.', fa: 'فقط مدیرهای گروه می‌تونن این کار رو بکنن.',
    ar: 'يمكن للمشرفين فقط فعل ذلك.', ru: 'Это могут делать только админы группы.', es: 'Solo los admins del grupo pueden hacer esto.',
  },

  // --- errors (the code of parse.js / split.js errors, or of a command) ---------------
  err_usage: {
    en: 'Usage: /add 60 Dinner\nOr name the people: /add 60 Dinner @ann @bob', fa: 'روش استفاده: /add 60 شام\nیا افراد رو بنویس: /add 60 شام @ann @bob',
    ar: 'الاستخدام: /add 60 عشاء\nأو اذكر الأشخاص: /add 60 عشاء @ann @bob', ru: 'Использование: /add 60 Ужин\nИли назови людей: /add 60 Ужин @ann @bob',
    es: 'Uso: /add 60 Cena\nO nombra a las personas: /add 60 Cena @ann @bob',
  },
  err_bad_amount: {
    en: '“{amount}” is not an amount. Example: /add 12.50 Pizza', fa: '«{amount}» مبلغ معتبری نیست. مثال: /add 12.50 پیتزا',
    ar: '«{amount}» ليس مبلغًا صالحًا. مثال: /add 12.50 بيتزا', ru: '«{amount}» не сумма. Пример: /add 12.50 Пицца', es: '«{amount}» no es un importe. Ejemplo: /add 12.50 Pizza',
  },
  err_nobody: {
    en: 'Nobody to split with: people need to /join the pool first.', fa: 'کسی برای تقسیم نیست: افراد اول باید /join بزنن.',
    ar: 'لا أحد للتقسيم معه: يجب أن ينضم الأشخاص أولًا بـ /join.', ru: 'Не с кем делить: сначала нужно вступить через /join.', es: 'No hay con quién dividir: primero hay que hacer /join.',
  },
  err_duplicate: {
    en: 'Each person can appear only once.', fa: 'هر نفر فقط یک بار می‌تونه بیاد.', ar: 'يمكن أن يظهر كل شخص مرة واحدة فقط.',
    ru: 'Каждый человек может быть указан только один раз.', es: 'Cada persona puede aparecer solo una vez.',
  },
  err_missing_amount: {
    en: 'Give every person a value, or leave out at most one amount.', fa: 'برای هر نفر یه مقدار بنویس، یا حداکثر یک مبلغ رو خالی بذار.',
    ar: 'أعطِ كل شخص قيمة، أو اترك مبلغًا واحدًا على الأكثر.', ru: 'Укажи значение для каждого или пропусти не больше одной суммы.', es: 'Da un valor a cada persona o deja sin valor como mucho un importe.',
  },
  err_sum: {
    en: 'The amounts add up to {sum}, not {amount}.', fa: 'جمع مبلغ‌ها {sum} می‌شه، نه {amount}.', ar: 'مجموع المبالغ {sum} وليس {amount}.',
    ru: 'Суммы дают {sum}, а не {amount}.', es: 'Los importes suman {sum}, no {amount}.',
  },
  err_percent: {
    en: 'The percentages add up to {sum}, not 100%.', fa: 'جمع درصدها {sum} می‌شه، نه ۱۰۰٪.', ar: 'مجموع النسب {sum} وليس 100%.',
    ru: 'Проценты дают {sum}, а не 100%.', es: 'Los porcentajes suman {sum}, no 100%.',
  },
  err_mixed: {
    en: 'Use one kind of value: amounts, percents or shares.', fa: 'فقط یه نوع مقدار بنویس: مبلغ، درصد یا سهم.',
    ar: 'استخدم نوعًا واحدًا من القيم: مبالغ أو نسب أو حصص.', ru: 'Используй один тип значений: суммы, проценты или доли.', es: 'Usa un solo tipo de valor: importes, porcentajes o partes.',
  },
  err_bad_value: {
    en: '“{value}” is not an amount, a percent (40%) or shares (2x).', fa: '«{value}» مبلغ، درصد (40%) یا سهم (2x) معتبری نیست.',
    ar: '«{value}» ليس مبلغًا أو نسبة (40%) أو حصصًا (2x).', ru: '«{value}» — не сумма, не процент (40%) и не доли (2x).', es: '«{value}» no es un importe, un porcentaje (40%) ni partes (2x).',
  },
  err_bad_payer: {
    en: 'Write the payer like paid=@ann.', fa: 'پرداخت‌کننده رو این‌طوری بنویس: paid=@ann.', ar: 'اكتب الدافع هكذا: paid=@ann.',
    ru: 'Укажи плательщика так: paid=@ann.', es: 'Escribe quién pagó así: paid=@ann.',
  },
  err_not_member: {
    en: '{who} is not in the pool: they need to /join first.', fa: '{who} عضو صندوق نیست: اول باید /join بزنه.',
    ar: '{who} ليس في الصندوق: يجب أن ينضم أولًا بـ /join.', ru: '{who} не в общем счёте: сначала нужно /join.', es: '{who} no está en el fondo: debe hacer /join primero.',
  },
  err_unknown_user: {
    en: 'I don\'t know {who} here: ask them to /join first.', fa: '{who} رو اینجا نمی‌شناسم: بگو اول /join بزنه.',
    ar: 'لا أعرف {who} هنا: اطلب منه أن ينضم بـ /join أولًا.', ru: 'Не знаю {who} здесь: пусть сначала сделает /join.', es: 'No conozco a {who} aquí: pídele que haga /join primero.',
  },
  err_no_such_number: {
    en: 'There is no person #{n} on that card.', fa: 'نفر شمارهٔ {n} توی اون کارت نیست.', ar: 'لا يوجد شخص رقم {n} في تلك البطاقة.',
    ru: 'В этой карточке нет человека №{n}.', es: 'No hay una persona n.º {n} en esa tarjeta.',
  },
  err_usage_custom: {
    en: 'Reply with a value for each person, like @ann=30 @bob=20.', fa: 'برای هر نفر یه مقدار بنویس، مثل @ann=30 @bob=20.',
    ar: 'رُدّ بقيمة لكل شخص، مثل @ann=30 @bob=20.', ru: 'Ответь значением для каждого, например @ann=30 @bob=20.', es: 'Responde con un valor para cada persona, como @ann=30 @bob=20.',
  },
  err_usage_settle: {
    en: 'Usage: /settle @ann 20\nOr /settle @ann to pay everything you owe ann.', fa: 'روش استفاده: /settle @ann 20\nیا /settle @ann برای پرداخت همهٔ بدهی‌ت به ann.',
    ar: 'الاستخدام: /settle @ann 20\nأو /settle @ann لدفع كل ما عليك لـ ann.', ru: 'Использование: /settle @ann 20\nИли /settle @ann, чтобы отдать ann весь долг.', es: 'Uso: /settle @ann 20\nO /settle @ann para pagar todo lo que debes a ann.',
  },
  err_settle_self: {
    en: 'You can\'t pay yourself.', fa: 'نمی‌تونی به خودت پرداخت کنی.', ar: 'لا يمكنك الدفع لنفسك.', ru: 'Нельзя платить самому себе.', es: 'No puedes pagarte a ti mismo.',
  },
  err_settle_none: {
    en: 'You don\'t owe {who} anything. To record a payment anyway: /settle {who} 20', fa: 'تو به {who} بدهکار نیستی. برای ثبت پرداخت: /settle {who} 20',
    ar: 'لا تدين لـ {who} بشيء. لتسجيل دفعة على أي حال: /settle {who} 20', ru: 'Ты ничего не должен(на) {who}. Записать платёж всё равно: /settle {who} 20',
    es: 'No debes nada a {who}. Para registrar un pago igualmente: /settle {who} 20',
  },
  err_generic: {
    en: '⚠️ Something went wrong. Please try again.', fa: '⚠️ مشکلی پیش اومد. دوباره امتحان کن.', ar: '⚠️ حدث خطأ. حاول مرة أخرى.',
    ru: '⚠️ Что-то пошло не так. Попробуй ещё раз.', es: '⚠️ Algo salió mal. Inténtalo de nuevo.',
  },
  err_number: {
    en: 'Give the expense number, like /undo 12.', fa: 'شمارهٔ خرج رو بنویس، مثل /undo 12.', ar: 'اكتب رقم المصروف، مثل /undo 12.',
    ru: 'Укажи номер расхода, например /undo 12.', es: 'Indica el número del gasto, como /undo 12.',
  },
};

export const STRINGS = { ...strings, ...coreStrings, ...crewStrings, ...modStrings };
export const t = makeT(STRINGS);
