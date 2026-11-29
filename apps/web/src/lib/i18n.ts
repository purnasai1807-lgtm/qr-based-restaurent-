export type SupportedLocale = "en" | "hi";

const DICTIONARY: Record<SupportedLocale, Record<string, string>> = {
  en: {
    brand_tagline: "Effortless QR Restaurant Operations",
    sign_in: "Sign In",
    start_free_trial: "Start Free Trial",
    browse_menu: "Menu",
    cart: "Cart",
    my_orders: "Orders",
    bill_pay: "Bill & Pay",
    start_dining: "Start Dining",
    place_order: "Confirm Order",
    request_waiter: "Call Waiter",
    request_bill: "Request Bill",
    offline_notice: "You are offline. Unsent changes are safely queued and will sync when reconnected. Online payments and table availability require live connectivity.",
    sync_now: "Sync Queued Actions",
    no_data_yet: "No data recorded yet.",
    confirm_cleaned: "Confirm Table Cleaned",
  },
  hi: {
    brand_tagline: "सरल क्यूआर रेस्तरां प्रबंधन",
    sign_in: "साइन इन करें",
    start_free_trial: "निःशुल्क ट्रायल शुरू करें",
    browse_menu: "मेनू",
    cart: "कार्ट",
    my_orders: "ऑर्डर",
    bill_pay: "बिल और भुगतान",
    start_dining: "डाइनिंग शुरू करें",
    place_order: "ऑर्डर कन्फर्म करें",
    request_waiter: "वेटर बुलाएं",
    request_bill: "बिल मांगें",
    offline_notice: "आप ऑफ़लाइन हैं। बिना भेजे गए कार्य सुरक्षित रूप से कतार में हैं। ऑनलाइन भुगतान के लिए इंटरनेट आवश्यक है।",
    sync_now: "सिंक करें",
    no_data_yet: "अभी कोई डेटा दर्ज नहीं हुआ है।",
    confirm_cleaned: "टेबल सफाई की पुष्टि करें",
  },
};

export function t(key: string, locale: SupportedLocale = "en"): string {
  return DICTIONARY[locale]?.[key] || DICTIONARY.en[key] || key;
}
