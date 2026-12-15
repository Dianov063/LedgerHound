import en from '@/messages/en.json';
import ru from '@/messages/ru.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import ar from '@/messages/ar.json';
import zh from '@/messages/zh.json';

export const LOCALES = ['en','ru','es','fr','ar','zh'] as const;
export type Locale = typeof LOCALES[number];
const messages = {en,ru,es,fr,ar,zh};
export const languageNames = {en:'English',ru:'Русский',es:'Español',fr:'Français',ar:'العربية',zh:'中文'};
const extra = {
  en:{language:'Language',website:'Open website',countryCode:'Enter a two-letter country code, for example US, GB or DE. Reply to this message.',reply:'Reply to the latest question from this bot, or use /check to start again.',country:'Another country',reportInfo:'The complaint form opens inside Telegram. Files, CAPTCHA, email verification and moderation work as on the website. No complaint has been submitted by pressing this button.',privacy:'Messages sent here pass through Telegram. Do not send passwords or complaint evidence in this chat; use the protected complaint form.',limited:'Too many checks. Try again later.',stale:'This button has expired. Use /start.',more:'More results may exist. Check the website.'},
  ru:{language:'Язык',website:'Открыть сайт',countryCode:'Введите двухбуквенный код страны, например US, RU или DE. Ответьте на это сообщение.',reply:'Ответьте на последний вопрос бота или начните заново командой /check.',country:'Другая страна',reportInfo:'Форма жалобы открывается внутри Telegram. В ней работают файлы, CAPTCHA, подтверждение email и модерация, как на сайте. Нажатие кнопки ещё не отправляет жалобу.',privacy:'Сообщения в этом чате проходят через Telegram. Не отправляйте сюда пароли или доказательства по жалобе — используйте защищённую форму.',limited:'Слишком много проверок. Попробуйте позже.',stale:'Эта кнопка устарела. Используйте /start.',more:'Могут быть другие результаты. Проверьте на сайте.'},
  es:{language:'Idioma',website:'Abrir sitio web',countryCode:'Introduce el código de país de dos letras, por ejemplo ES, US o MX. Responde a este mensaje.',reply:'Responde a la última pregunta del bot o empieza de nuevo con /check.',country:'Otro país',reportInfo:'El formulario se abre dentro de Telegram. Los archivos, CAPTCHA, verificación de email y moderación funcionan como en el sitio. Pulsar el botón aún no envía una denuncia.',privacy:'Los mensajes de este chat pasan por Telegram. No envíes contraseñas ni pruebas aquí; usa el formulario protegido.',limited:'Demasiadas consultas. Inténtalo más tarde.',stale:'Este botón ha caducado. Usa /start.',more:'Puede haber más resultados. Consulta el sitio web.'},
  fr:{language:'Langue',website:'Ouvrir le site',countryCode:'Saisissez un code pays à deux lettres, par exemple FR, US ou BE. Répondez à ce message.',reply:'Répondez à la dernière question du bot ou recommencez avec /check.',country:'Autre pays',reportInfo:'Le formulaire s’ouvre dans Telegram. Pièces jointes, CAPTCHA, vérification de l’email et modération fonctionnent comme sur le site. Appuyer sur le bouton n’envoie pas encore de signalement.',privacy:'Les messages de cette conversation passent par Telegram. N’envoyez ni mot de passe ni justificatifs ici ; utilisez le formulaire protégé.',limited:'Trop de recherches. Réessayez plus tard.',stale:'Ce bouton a expiré. Utilisez /start.',more:'D’autres résultats peuvent exister. Consultez le site.'},
  ar:{language:'اللغة',website:'فتح الموقع',countryCode:'أدخل رمز البلد من حرفين، مثل AE أو US أو SA. ردّ على هذه الرسالة.',reply:'ردّ على آخر سؤال من البوت أو ابدأ مجددًا باستخدام /check.',country:'بلد آخر',reportInfo:'يفتح نموذج البلاغ داخل Telegram. تعمل الملفات وCAPTCHA وتأكيد البريد والمراجعة كما في الموقع. الضغط على الزر لا يرسل بلاغًا بعد.',privacy:'تمر رسائل هذه المحادثة عبر Telegram. لا ترسل كلمات مرور أو أدلة هنا؛ استخدم النموذج المحمي.',limited:'طلبات تحقق كثيرة. حاول لاحقًا.',stale:'انتهت صلاحية هذا الزر. استخدم /start.',more:'قد توجد نتائج أخرى. تحقّق عبر الموقع.'},
  zh:{language:'语言',website:'打开网站',countryCode:'请输入两位国家代码，例如 CN、US 或 GB。请回复此消息。',reply:'请回复机器人的最新问题，或用 /check 重新开始。',country:'其他国家',reportInfo:'举报表单在 Telegram 内打开。文件、CAPTCHA、邮箱验证和审核与网站相同。点击按钮尚未提交举报。',privacy:'此聊天中的消息会经过 Telegram。请勿在此发送密码或举报证据，请使用受保护的举报表单。',limited:'查询过多，请稍后重试。',stale:'此按钮已失效，请使用 /start。',more:'可能还有其他结果，请在网站上查询。'},
};
export const localeOf = (value:unknown):Locale => {
  const code=typeof value==='string'?value.toLowerCase().split(/[-_]/)[0]:'';
  return LOCALES.includes(code as Locale)?code as Locale:'en';
};
export const copy = (locale:Locale) => ({...messages[locale].assistant,...extra[locale]});
