import { useSyncExternalStore } from 'react'

// Light-weight translation: English text is the key; a language file maps it to the other language, and anything missing stays English.
// Covers the menus, bottom bar, account menu and the log in / sign up / password pages. More screens can be added to HI below over time.
const KEY = 'tb_lang'
export const LANGS = [['en', 'English'], ['hi', 'हिन्दी']]
const subs = new Set()
export const getLang = () => { try { return localStorage.getItem(KEY) === 'hi' ? 'hi' : 'en' } catch { return 'en' } }
export const setLang = (l) => {
  try { localStorage.setItem(KEY, l) } catch { /* private mode */ }
  document.documentElement.lang = l
  subs.forEach((f) => f())
}
if (typeof document !== 'undefined') document.documentElement.lang = getLang()

const HI = {
  // menus
  'Platform': 'प्लेटफ़ॉर्म', 'Platform admin': 'प्लेटफ़ॉर्म एडमिन', 'Plans': 'प्लान', 'Dashboard': 'डैशबोर्ड', 'Sales': 'बिक्री', 'Customers': 'ग्राहक',
  'Recurring invoices': 'आवर्ती इनवॉइस', 'Purchases': 'खरीद', 'Vendors': 'विक्रेता', 'Catalogue': 'कैटलॉग', 'Stock & money': 'स्टॉक और पैसा',
  'Items': 'आइटम', 'Items & inventory': 'आइटम और इन्वेंटरी', 'Expenses': 'खर्चे', 'Payments': 'भुगतान', 'Reports': 'रिपोर्ट', 'Accounting': 'लेखा',
  'Books of accounts': 'खाता बही', 'Account': 'खाता', 'Activity log': 'गतिविधि लॉग', 'Settings': 'सेटिंग्स', 'Home': 'होम', 'Invoices': 'इनवॉइस', 'More': 'और',
  'Invoice': 'इनवॉइस', 'Quotations': 'कोटेशन', 'Proforma invoices': 'प्रोफ़ॉर्मा इनवॉइस', 'Delivery challans': 'डिलीवरी चालान', 'Credit notes': 'क्रेडिट नोट',
  'Purchase orders': 'खरीद ऑर्डर', 'Purchase bills': 'खरीद बिल', 'Debit notes': 'डेबिट नोट',
  'Your business': 'आपका व्यवसाय', 'plan': 'प्लान', 'Free': 'फ्री', 'Business': 'बिज़नेस', 'Pro': 'प्रो', 'Super admin': 'सुपर एडमिन',
  'Menu': 'मेनू', 'Close menu': 'मेनू बंद करें', 'Loading…': 'लोड हो रहा है…', 'Log out': 'लॉग आउट', 'Language': 'भाषा',
  // auth
  'Welcome back': 'वापसी पर स्वागत है', 'Log in to your TrackBill account.': 'अपने TrackBill खाते में लॉग इन करें।', 'Email': 'ईमेल', 'Password': 'पासवर्ड',
  'Forgot password?': 'पासवर्ड भूल गए?', 'Log in': 'लॉग इन', 'Logging in…': 'लॉग इन हो रहा है…', 'New here?': 'नए हैं?', 'Create a free account': 'मुफ़्त खाता बनाएँ',
  'Back to log in': 'लॉग इन पर वापस जाएँ', 'We will email you a link to choose a new one.': 'हम आपको नया पासवर्ड चुनने का लिंक ईमेल करेंगे।',
  'Send reset link': 'रीसेट लिंक भेजें', 'Sending…': 'भेज रहे हैं…', 'Choose a new password': 'नया पासवर्ड चुनें', 'Use at least 6 characters.': 'कम से कम 6 अक्षर रखें।',
  'New password': 'नया पासवर्ड', 'Change password': 'पासवर्ड बदलें', 'Saving…': 'सहेज रहे हैं…', 'Your password has been changed.': 'आपका पासवर्ड बदल दिया गया है।',
  'Create your account': 'अपना खाता बनाएँ', 'Set up your business in under a minute.': 'एक मिनट से कम में अपना व्यवसाय सेट करें।', 'Already have an account?': 'पहले से खाता है?',
  'Your name': 'आपका नाम', 'Business name': 'व्यवसाय का नाम', 'Password (min 6 characters)': 'पासवर्ड (कम से कम 6 अक्षर)', 'Creating…': 'बन रहा है…', 'Create free account': 'मुफ़्त खाता बनाएँ',
  'Free to start. No card needed.': 'मुफ़्त शुरुआत। कार्ड की ज़रूरत नहीं।', 'Payments, dues and GST summaries in one place': 'भुगतान, बकाया और GST सारांश एक ही जगह',
  'Bill faster. Track every rupee.': 'तेज़ी से बिल बनाएँ। हर रुपये का हिसाब रखें।',
  'GST-ready invoices with CGST / SGST / IGST': 'CGST / SGST / IGST के साथ GST-तैयार इनवॉइस', 'Inventory that updates itself with every bill': 'हर बिल के साथ अपने-आप अपडेट होने वाली इन्वेंटरी',
}
const DICT = { hi: HI }

const sub = (f) => { subs.add(f); return () => subs.delete(f) }
export const useLang = () => useSyncExternalStore(sub, getLang, () => 'en')
export const t = (s) => (getLang() === 'en' ? s : DICT[getLang()]?.[s] ?? s)
