// Owner: agent E. Hand-written evaluation cases for the bundled sample repo (src/data/sample-repo.ts).
// 12 cases per replayable call site. input keys equal the {variables} of that file's prompt template.
// label and json tasks carry gold answers (checked by hand against the prompt's rules, including its tie-break rules);
// text tasks (hand-off summary, reply draft) have no gold. Hard cases rely on distractors, never on genuine ambiguity.
// source is "gold" for every case: they come from this curated set, not from a model.
// All people, companies and addresses are fictional.
import type { CallSite, EvalCase } from "@/lib/types";

type RawCase = { id: string; input: Record<string, string>; gold?: string };
const j = (o: unknown) => JSON.stringify(o);

// ---------------------------------------------------------------- a. ticket triage (label)
const TRIAGE: RawCase[] = [
  { id: "triage-01", gold: "billing", input: { customer_name: "Grace Whitfield", customer_email: "grace.whitfield@example.com", subject: "Charged twice for my order",
    body: "Hi, I placed one order on Monday (KP-30112) but my card statement shows two charges of 46.20. Please refund the duplicate charge." } },
  { id: "triage-02", gold: "technical_issue", input: { customer_name: "Omar Haddad", customer_email: "omar.haddad@example.com", subject: "Checkout page shows an error",
    body: "Every time I press Pay on the checkout page I get 'Something went wrong (500)'. Tried Chrome and Safari, same thing. Please fix it." } },
  { id: "triage-03", gold: "account_access", input: { customer_name: "Lena Novak", customer_email: "lena.novak@example.com", subject: "Locked out",
    body: "I lost my phone so I can't get the two-factor code, and now my account says it's locked after too many attempts. How do I get back in?" } },
  { id: "triage-04", gold: "shipping", input: { customer_name: "Samuel Adeyemi", customer_email: "samuel.adeyemi@example.com", subject: "Where is my parcel?",
    body: "Tracking for order KP-30245 has said 'in transit' for nine days with no update. Can you find out where my parcel is?" } },
  { id: "triage-05", gold: "feature_request", input: { customer_name: "Ines Carvalho", customer_email: "ines.carvalho@example.com", subject: "Wishlist sharing",
    body: "Would you consider letting us share a wishlist link with family before birthdays? I'd use it all the time. Thanks for a lovely shop!" } },
  { id: "triage-06", gold: "billing", input: { customer_name: "Peter Lindgren", customer_email: "peter.lindgren@example.com", subject: "App bug?",
    body: "Your app told me my card was declined, so I paid again. Now my bank shows both payments went through. I don't care about the app message, I just want the second payment of 89.00 refunded." } },
  { id: "triage-07", gold: "account_access", input: { customer_name: "Fatima Zahra", customer_email: "fatima.zahra@example.com", subject: "Delivery problem",
    body: "I wanted to check the delivery date for my order, but when I log in it says my account has been deactivated. Please reactivate my account so I can see my orders." } },
  { id: "triage-08", gold: "technical_issue", input: { customer_name: "Chris Mbeki", customer_email: "chris.mbeki@example.com", subject: "Your new feature doesn't work",
    body: "The 'download invoice' button you added last week gives me an empty PDF every time, for every order. Could you fix it?" } },
  { id: "triage-09", gold: "feature_request", input: { customer_name: "Hiro Yamada", customer_email: "hiro.yamada@example.com", subject: "Gift option",
    body: "Everything about my last order was fine and it arrived quickly. For next time: could you add an option to include a handwritten gift note and hide the prices on the packing slip?" } },
  { id: "triage-10", gold: "shipping", input: { customer_name: "Anna Kowalczyk", customer_email: "anna.kowalczyk@example.com", subject: "Broken on arrival",
    body: "The parcel for order KP-30377 arrived crushed and the glass carafe inside is shattered. Please send a replacement carafe." } },
  { id: "triage-11", gold: "shipping", input: { customer_name: "Daniel Osei", customer_email: "daniel.osei@example.com", subject: "Billing question about order KP-30520",
    body: "I was billed for order KP-30520 as two boxes, and the invoice and the charge are both correct. But only one box was delivered. Please ship the missing second box." } },
  { id: "triage-12", gold: "billing", input: { customer_name: "Rosa Jimenez", customer_email: "rosa.jimenez@example.com", subject: "Late express delivery",
    body: "My parcel for order KP-30455 arrived four days after the guaranteed express date. It's here now and everything inside is fine, but please refund the 7.95 express delivery fee I paid." } },
];

// ---------------------------------------------------------------- b. urgency (label)
const URGENCY: RawCase[] = [
  { id: "urgency-01", gold: "high", input: { customer_name: "Mark Ellison", message: "None of our 40 staff accounts can log in since 9am, everyone gets 'service unavailable'. We cannot work at all." } },
  { id: "urgency-02", gold: "low", input: { customer_name: "Julia Brandt", message: "Just wanted to say the new store layout is lovely and the mugs I ordered are perfect. Thank you!" } },
  { id: "urgency-03", gold: "medium", input: { customer_name: "Kofi Asante", message: "Search keeps showing items that are out of stock. If I refresh twice it shows the right ones, but it's annoying." } },
  { id: "urgency-04", gold: "low", input: { customer_name: "Elif Demir", message: "Do you plan to offer the website in Turkish at some point?" } },
  { id: "urgency-05", gold: "high", input: { customer_name: "Nadia Petrov", message: "I just got an email that my account password and delivery address were changed. That wasn't me. Someone else is in my account." } },
  { id: "urgency-06", gold: "high", input: { customer_name: "George Lambert", message: "Hello, sorry to bother you. Since this morning every customer payment on our wholesale checkout fails, so we haven't been able to take a single order today. No rush on a long reply, whenever you have a moment." } },
  { id: "urgency-07", gold: "medium", input: { customer_name: "Brian Kelly", message: "THIS IS RIDICULOUS!!! The order history page is blank AGAIN. I had to dig through my emails to find my receipts. FIX IT." } },
  { id: "urgency-08", gold: "medium", input: { customer_name: "Sara Holm", message: "The invoice for order KP-30418 shows our old company address. Could you correct it and resend? Our accountant needs it by the end of the month." } },
  { id: "urgency-09", gold: "low", input: { customer_name: "Ravi Iyer", message: "Where can I find the care instructions for the linen napkins?" } },
  { id: "urgency-10", gold: "high", input: { customer_name: "Claire Dubois", message: "If the duplicate charge of 1,200 EUR is not refunded by Friday I will cancel my membership and talk to my lawyer." } },
  { id: "urgency-11", gold: "low", input: { customer_name: "Tyler Brooks", message: "URGENT!!!! do you guys sell the blue enamel kettle in a bigger size?? just curious for christmas ideas" } },
  { id: "urgency-12", gold: "medium", input: { customer_name: "Mei Lin", message: "Order confirmation emails arrive about an hour late. We're checking the orders page manually in the meantime." } },
];

// ---------------------------------------------------------------- c. refund extraction (json, 5 fields)
const REFUND: RawCase[] = [
  { id: "refund-01", input: { sender: "Maria Okafor <maria.okafor@example.com>", subject: "Broken teapot",
    body: "Hi, my order KP-20417 arrived today and the ceramic teapot was cracked in the box. It cost 38.50. Please refund it.\nThanks, Maria Okafor" },
    gold: j({ order_number: "KP-20417", customer_name: "Maria Okafor", customer_email: "maria.okafor@example.com", refund_amount: 38.5, reason: "damaged" }) },
  { id: "refund-02", input: { sender: "Tom Brennan <T.Brennan@Example.com>", subject: "Wrong colour",
    body: "Hello, I ordered the sage green throw (order KP-20533) but you sent a mustard yellow one. I'd like my 64.00 back rather than an exchange.\nTom Brennan" },
    gold: j({ order_number: "KP-20533", customer_name: "Tom Brennan", customer_email: "t.brennan@example.com", refund_amount: 64, reason: "wrong_item" }) },
  { id: "refund-03", input: { sender: "Aiko Tanaka <aiko.tanaka@example.com>", subject: "Order still not here",
    body: "Order KP-20611 was promised for 2 May and it is now 20 May. Please cancel it and refund the full 112.90.\nAiko Tanaka" },
    gold: j({ order_number: "KP-20611", customer_name: "Aiko Tanaka", customer_email: "aiko.tanaka@example.com", refund_amount: 112.9, reason: "late_delivery" }) },
  { id: "refund-04", input: { sender: "Lucas Ferreira <lucas.ferreira@example.com>", subject: "Lamp is tiny",
    body: "The listing for the Arc floor lamp (order KP-20702) said 180 cm tall. What arrived is barely 120 cm. I want a refund.\nLucas Ferreira" },
    gold: j({ order_number: "KP-20702", customer_name: "Lucas Ferreira", customer_email: "lucas.ferreira@example.com", refund_amount: null, reason: "not_as_described" }) },
  { id: "refund-05", input: { sender: "Priya Raman <priya.raman@example.com>", subject: "Return please",
    body: "Hi there, I bought the oak serving board last week but I've changed my mind, it doesn't suit my kitchen. It's unused. Can I get my 29.99 back? I can't find the order email, sorry.\nPriya Raman" },
    gold: j({ order_number: null, customer_name: "Priya Raman", customer_email: "priya.raman@example.com", refund_amount: 29.99, reason: "changed_mind" }) },
  { id: "refund-06", input: { sender: "Marco Rossi <marco.rossi@example.com>", subject: "Refund for my mother's order",
    body: "Hello, I'm writing for my mother, Elena Rossi (elena.rossi@example.com), who placed order KP-20788. The set of four glasses arrived with two of them shattered. She would like 22.00 back for the two broken glasses. Please reply to her directly.\nMarco" },
    gold: j({ order_number: "KP-20788", customer_name: "Elena Rossi", customer_email: "elena.rossi@example.com", refund_amount: 22, reason: "damaged" }) },
  { id: "refund-07", input: { sender: "Hannah Schulz <hannah.schulz@example.com>", subject: "Wrong item again",
    body: "My last order KP-20150 was perfect, but order KP-20841 contained a linen apron instead of the cotton tea towels I bought. The tracking number was 1Z999AA10123456784. Please refund the 18.75 for the tea towels.\nHannah Schulz" },
    gold: j({ order_number: "KP-20841", customer_name: "Hannah Schulz", customer_email: "hannah.schulz@example.com", refund_amount: 18.75, reason: "wrong_item" }) },
  { id: "refund-08", input: { sender: "David Mensah <david.mensah@example.com>", subject: "Refund lamp + shipping",
    body: "Order KP-20903: the bedside lamp arrived with a dented shade. Please refund the lamp (45.00) and the shipping fee I paid for it (5.99).\nDavid Mensah" },
    gold: j({ order_number: "KP-20903", customer_name: "David Mensah", customer_email: "david.mensah@example.com", refund_amount: 50.99, reason: "damaged" }) },
  { id: "refund-09", input: { sender: "Sofia Lindqvist <sofia.lindqvist@example.com>", subject: "Disappointed",
    body: "Order KP-21004 came a week late, and the vase doesn't look anything like the photos: the glaze is matte grey, not glossy blue. I'd like a refund of 54.00.\nSofia Lindqvist" },
    gold: j({ order_number: "KP-21004", customer_name: "Sofia Lindqvist", customer_email: "sofia.lindqvist@example.com", refund_amount: 54, reason: "late_delivery" }) },
  { id: "refund-10", input: { sender: "j.okoro@example.com", subject: "refund",
    body: "hi, the duvet cover from order KP-21077 is the wrong one, i ordered king size and you sent a single. refund 79.00 pls\nJames Okoro" },
    gold: j({ order_number: "KP-21077", customer_name: "James Okoro", customer_email: "j.okoro@example.com", refund_amount: 79, reason: "wrong_item" }) },
  { id: "refund-11", input: { sender: "Chloe Martin <chloe.martin@example.com>", subject: "Dining chairs",
    body: "Hello, I paid 1,249.00 for the set of six dining chairs (order KP-21130) and one chair arrived with a snapped leg. Please refund the full 1,249.00, I don't want an incomplete set.\nChloe Martin" },
    gold: j({ order_number: "KP-21130", customer_name: "Chloe Martin", customer_email: "chloe.martin@example.com", refund_amount: 1249, reason: "damaged" }) },
  { id: "refund-12", input: { sender: "Ben Achterberg <ben.achterberg@example.com>", subject: "Cancel order KP-21188",
    body: "Hi, I placed order KP-21188 an hour ago for the cast iron skillet but found one I like better elsewhere. Please cancel it and refund me.\nBen Achterberg" },
    gold: j({ order_number: "KP-21188", customer_name: "Ben Achterberg", customer_email: "ben.achterberg@example.com", refund_amount: null, reason: "changed_mind" }) },
];

// ---------------------------------------------------------------- d. invoice extraction (json, 8 fields)
const INVOICE: RawCase[] = [
  { id: "invoice-01", input: { invoice_text: "INVOICE\nPinecrest Ceramics Ltd\nInvoice No: PC-2026-0412\nDate: 14 April 2026\n\nBill to: Kettle & Pine, 12 Harbour Road, Bristol\n\nItem                     Qty  Unit    Amount\nStoneware mug, sage      48   6.50    312.00\nStoneware bowl, sage     24   9.25    222.00\n\nSubtotal                              534.00\nVAT 20%                               106.80\nTotal                             GBP 640.80" },
    gold: j({ invoice_number: "PC-2026-0412", vendor_name: "Pinecrest Ceramics Ltd", invoice_date: "2026-04-14", currency: "GBP", line_item_count: 2, subtotal: 534, tax: 106.8, total: 640.8 }) },
  { id: "invoice-02", input: { invoice_text: "Northfield Textiles Inc.\nINVOICE NO. NT-88213\nInvoice date: March 3, 2026\nDue: April 2, 2026\n\nDescription          Qty   Price     Total\nLinen tea towel      200   $3.40     $680.00\nCotton apron         60    $11.00    $660.00\nCanvas tote          100   $4.75     $475.00\n\nSubtotal: $1,815.00\nSales tax (0%): $0.00\nTOTAL: $1,815.00" },
    gold: j({ invoice_number: "NT-88213", vendor_name: "Northfield Textiles Inc.", invoice_date: "2026-03-03", currency: "USD", line_item_count: 3, subtotal: 1815, tax: 0, total: 1815 }) },
  { id: "invoice-03", input: { invoice_text: "Rechnung\nHolzwerk Brandt GmbH\nRechnungsnummer: HB-5531\nRechnungsdatum: 7. Mai 2026\n\nPos. Beschreibung          Menge  Einzelpreis  Betrag\n1    Schneidebrett Eiche   30     18,00 EUR    540,00 EUR\n2    Servierbrett Nuss     20     24,50 EUR    490,00 EUR\n\nNettobetrag                                   1.030,00 EUR\nUSt. 19 %                                       195,70 EUR\nGesamtbetrag                                  1.225,70 EUR" },
    gold: j({ invoice_number: "HB-5531", vendor_name: "Holzwerk Brandt GmbH", invoice_date: "2026-05-07", currency: "EUR", line_item_count: 2, subtotal: 1030, tax: 195.7, total: 1225.7 }) },
  { id: "invoice-04", input: { invoice_text: "Bluewater Logistics LLC - Invoice\nInvoice number: BWL-10027\nIssued: 2026-02-28\nCurrency: USD\n\nFreight Bristol to Boston, 4 pallets      1,200.00\nCustoms brokerage fee                       150.00\nFuel surcharge                               84.00\n\nSubtotal                                  1,434.00\nTax                                           0.00\nInvoice total                             1,434.00\nPayment received 2026-03-05                -500.00\nBalance due                                 934.00" },
    gold: j({ invoice_number: "BWL-10027", vendor_name: "Bluewater Logistics LLC", invoice_date: "2026-02-28", currency: "USD", line_item_count: 3, subtotal: 1434, tax: 0, total: 1434 }) },
  { id: "invoice-05", input: { invoice_text: "Maple & Co. Homewares\nInvoice: MC-4471     Date: 2026-01-19\nSold to: Kettle & Pine (Toronto store)\nAll amounts in CAD\n\n3 x Wool blanket, charcoal @ 85.00 = 255.00\n5 x Beeswax candle set @ 22.00 = 110.00\n\nSubtotal 365.00\nGST 5% 18.25\nPST 8% 29.20\nTotal 412.45" },
    gold: j({ invoice_number: "MC-4471", vendor_name: "Maple & Co. Homewares", invoice_date: "2026-01-19", currency: "CAD", line_item_count: 2, subtotal: 365, tax: 47.45, total: 412.45 }) },
  { id: "invoice-06", input: { invoice_text: "Invoice INV-0093\nFrom: Fernhill Studio\nDate: June 2, 2026\nTo: Kettle & Pine marketing team\n\nProduct photography, spring catalogue (1 day)    1,800.00 USD\n\nTax: none\nTotal: 1,800.00 USD" },
    gold: j({ invoice_number: "INV-0093", vendor_name: "Fernhill Studio", invoice_date: "2026-06-02", currency: "USD", line_item_count: 1, subtotal: 1800, tax: 0, total: 1800 }) },
  { id: "invoice-07", input: { invoice_text: "Kiyomizu Pottery Co.\nInvoice No. KYO-2209\nInvoice Date: 2026/04/22\nCurrency: JPY\n\nMatcha bowl   x 40  @ 2,800   112,000\nBamboo whisk  x 40  @ 900      36,000\n\nSubtotal              148,000\nConsumption tax 10%    14,800\nTotal                 162,800" },
    gold: j({ invoice_number: "KYO-2209", vendor_name: "Kiyomizu Pottery Co.", invoice_date: "2026-04-22", currency: "JPY", line_item_count: 2, subtotal: 148000, tax: 14800, total: 162800 }) },
  { id: "invoice-08", input: { invoice_text: "Oakridge Candle Works\nInvoice OCW-3310 | 11 March 2026 | USD\n\n- Soy candle, cedar (x120) ........ 540.00\n- Soy candle, fig (x120) .......... 540.00\n- Shipping and handling ............ 45.00\n\nSubtotal 1,125.00\nSales tax 6% 67.50\nTotal 1,192.50" },
    gold: j({ invoice_number: "OCW-3310", vendor_name: "Oakridge Candle Works", invoice_date: "2026-03-11", currency: "USD", line_item_count: 3, subtotal: 1125, tax: 67.5, total: 1192.5 }) },
  { id: "invoice-09", input: { invoice_text: "Hartley Paper Goods\nVAT invoice HPG/26/0187\nDate of issue: 30 January 2026\n\nGift wrap roll, kraft      100 @ 1.20     120.00\nGift tag pack              150 @ 0.80     120.00\nGreeting card, assorted    200 @ 1.10     220.00\nRecycled tissue, ream       10 @ 7.50      75.00\n\nNet total                                 535.00\nVAT @ 20%                                 107.00\nAmount payable (GBP)                      642.00" },
    gold: j({ invoice_number: "HPG/26/0187", vendor_name: "Hartley Paper Goods", invoice_date: "2026-01-30", currency: "GBP", line_item_count: 4, subtotal: 535, tax: 107, total: 642 }) },
  { id: "invoice-10", input: { invoice_text: "Hi team, pasting the invoice below since the PDF won't attach.\n---\nSunrise Coffee Roasters\nInvoice # 2026-117\nDate: Feb 9, 2026\n\nHouse blend beans, 2 kg bag x 10 = $260.00\nDecaf beans, 1 kg bag x 5 = $85.00\n\nSubtotal $345.00\nTax (8.25%) $28.46\nTotal $373.46\n---\nThanks, Dana (Sunrise accounts, dana@example.com)" },
    gold: j({ invoice_number: "2026-117", vendor_name: "Sunrise Coffee Roasters", invoice_date: "2026-02-09", currency: "USD", line_item_count: 2, subtotal: 345, tax: 28.46, total: 373.46 }) },
  { id: "invoice-11", input: { invoice_text: "Clonmore Linen Ltd\nUnit 4, Galway Business Park, Galway\nInvoice: CL-7734\nDate: 18/05/2026\n\nNapkin set, natural    x 80   12.00   960.00\nTablecloth, natural    x 20   35.00   700.00\n\nSubtotal   EUR 1,660.00\nVAT 23%    EUR   381.80\nTotal      EUR 2,041.80" },
    gold: j({ invoice_number: "CL-7734", vendor_name: "Clonmore Linen Ltd", invoice_date: "2026-05-18", currency: "EUR", line_item_count: 2, subtotal: 1660, tax: 381.8, total: 2041.8 }) },
  { id: "invoice-12", input: { invoice_text: "Granite Ridge Supply Co.\nINVOICE NO. GRS-55102\nDATE: 2026-06-15\nAll amounts in USD\n\nPrevious balance ........................ 220.00\nCast iron skillet 10in   x 24  @ 19.50  = 468.00\nCast iron skillet 12in   x 12  @ 26.00  = 312.00\nDutch oven 5qt           x 6   @ 48.00  = 288.00\n\nSubtotal (this invoice)   1,068.00\nSales tax 7%                 74.76\nInvoice total             1,142.76\nTotal amount due incl. previous balance   1,362.76" },
    gold: j({ invoice_number: "GRS-55102", vendor_name: "Granite Ridge Supply Co.", invoice_date: "2026-06-15", currency: "USD", line_item_count: 3, subtotal: 1068, tax: 74.76, total: 1142.76 }) },
];

// ---------------------------------------------------------------- e. hand-off summary (text, no gold)
const HANDOFF: RawCase[] = [
  { id: "handoff-01", input: { customer_name: "Maria Okafor", customer_email: "maria.okafor@example.com",
    transcript: "Customer: My teapot from order KP-20417 arrived cracked.\nAgent (Sam): Sorry about that! Could you send a photo of the crack?\nCustomer: Sent it just now.\nAgent (Sam): Thanks, I've asked the warehouse whether we have a replacement in stock. I'll get back to you by tomorrow.\nCustomer: OK, but if there's no replacement I want the 38.50 refunded." } },
  { id: "handoff-02", input: { customer_name: "Omar Haddad", customer_email: "omar.haddad@example.com",
    transcript: "Customer: Checkout gives me a 500 error when I press Pay.\nAgent (Lee): Which browser are you using?\nCustomer: Chrome and Safari, both fail.\nAgent (Lee): Thanks. Engineering confirmed an outage on the payment page between 10:00 and 11:30 today. It should work now, could you try again?\nCustomer: Still failing. I've been trying to buy a gift for two days, this is really frustrating.\nAgent (Lee): I'm escalating to engineering with your account details." } },
  { id: "handoff-03", input: { customer_name: "Lena Novak", customer_email: "lena.novak@example.com",
    transcript: "Customer: I lost my phone and can't get my 2FA code. Account is locked.\nAgent (Ana): I can reset 2FA after verifying your identity. Can you confirm the postcode of your last delivery and the last four digits of the card used?\nCustomer: Postcode BS1 4QA, card ends 4417.\nAgent (Ana): Thanks, the postcode matches but the card doesn't match our records. Do you have another card on file?\nCustomer: Maybe the old one, ending 9902? I'm not sure." } },
  { id: "handoff-04", input: { customer_name: "Samuel Adeyemi", customer_email: "samuel.adeyemi@example.com",
    transcript: "Customer: Order KP-30245 has been 'in transit' for nine days.\nAgent (Ben): I've opened an investigation with the carrier, reference INV-55821. They usually reply within 48 hours.\nCustomer: It's a birthday present for Saturday.\nAgent (Ben): Understood. If the carrier can't locate it by Thursday, we'll send a replacement by express at no cost.\nCustomer: OK, thank you. Please keep me posted." } },
  { id: "handoff-05", input: { customer_name: "Claire Dubois", customer_email: "claire.dubois@example.com",
    transcript: "Customer: I was charged 1,200 EUR twice for my dining table, order KP-30502.\nAgent (Mia): I can see both charges. The second one is a duplicate authorisation.\nCustomer: Then refund it now. If it's not back by Friday I'm cancelling and calling my lawyer.\nAgent (Mia): I've submitted the refund of 1,200 EUR. Banks normally take 3-5 working days. I've also flagged it as priority with our payments team.\nCustomer: Friday. Not a day later." } },
  { id: "handoff-06", input: { customer_name: "Hiro Yamada", customer_email: "hiro.yamada@example.com",
    transcript: "Customer: Can you add gift notes and hide prices on the packing slip?\nAgent (Joe): Great idea. We don't support gift notes yet, but I've logged it with our product team.\nCustomer: Could you at least hide the price on my current order KP-30611? It's a gift.\nAgent (Joe): I've asked the warehouse; the order ships tomorrow morning, so they may not catch it in time.\nCustomer: Please try, it matters to me." } },
  { id: "handoff-07", input: { customer_name: "Anna Kowalczyk", customer_email: "anna.kowalczyk@example.com",
    transcript: "Customer: My parcel KP-30377 came crushed, the glass carafe is shattered.\nAgent (Eva): I'm so sorry. We'll send a replacement carafe, no need to return the broken one.\nCustomer: Thanks. Can it go to my work address instead? 5 Mill Lane, Leeds LS2 7EW.\nAgent (Eva): Sure. The replacement order is KP-30390 and ships today to the new address.\nCustomer: Perfect." } },
  { id: "handoff-08", input: { customer_name: "Peter Lindgren", customer_email: "peter.lindgren@example.com",
    transcript: "Customer: The app said my card was declined, so I paid twice. Refund the second 89.00 payment.\nAgent (Raj): I can see two payments of 89.00 on order KP-30701. I'll refund one.\nCustomer: When will I see it?\nAgent (Raj): The refund is issued; it takes 3-5 working days. I've also reported the false 'declined' message to the app team.\nCustomer: Fine. Make sure it doesn't happen to anyone else." } },
  { id: "handoff-09", input: { customer_name: "Sara Holm", customer_email: "sara.holm@example.com",
    transcript: "Customer: Invoice for KP-30418 has our old address. We moved to Storgatan 12, Malmo.\nAgent (Kim): I can reissue it. Should the company name stay 'Holm Design AB'?\nCustomer: Yes, and please add our VAT number SE556677889901.\nAgent (Kim): I need finance to approve adding a VAT number. I've sent them the request.\nCustomer: Our accountant needs it by the 30th." } },
  { id: "handoff-10", input: { customer_name: "Kofi Asante", customer_email: "kofi.asante@example.com",
    transcript: "Customer: Search keeps showing out-of-stock items.\nAgent (Tom): Thanks for reporting. Does it happen on mobile or desktop?\nCustomer: Both.\nAgent (Tom): Our team knows about it; a fix is planned for next week's release. Refreshing the page shows the correct stock in the meantime.\nCustomer: OK, not a big deal, just annoying." } },
  { id: "handoff-11", input: { customer_name: "Daniel Osei", customer_email: "daniel.osei@example.com",
    transcript: "Customer: Please change my account email to d.osei@example.net.\nAgent (Liv): For security I've sent a confirmation link to your current address daniel.osei@example.com.\nCustomer: I'm losing access to that mailbox on Friday.\nAgent (Liv): Please click the link before then. If you can't, reply here and we'll verify you another way.\nCustomer: Will do. Also, can you make sure my subscription renewal goes to the new email?" } },
  { id: "handoff-12", input: { customer_name: "Rosa Jimenez", customer_email: "rosa.jimenez@example.com",
    transcript: "Customer: How much would upgrading to Plus cost today?\nAgent (Ola): Plus is 59.00 a year. Your current Basic plan has 5 months left, worth 12.50, which we credit.\nCustomer: So I pay 46.50?\nAgent (Ola): Correct. Shall I upgrade you now?\nCustomer: Let me check with my partner first and I'll come back tomorrow." } },
];

// ---------------------------------------------------------------- f. reply draft from a KB passage (text, rag_qa, no gold)
const KB_RETURNS = "Returns: Unused items can be returned within 30 days of delivery for a full refund to the original payment method. Items must be in their original packaging. Return shipping is free for damaged or incorrect items; otherwise a 4.95 return label fee is deducted from the refund. Refunds are processed within 5 working days of the return arriving at our warehouse.";
const KB_SHIPPING = "Shipping: Standard delivery in the UK takes 3-5 working days and costs 3.95, free on orders over 50. Express delivery (next working day if ordered before 2pm) costs 7.95. We ship to the EU in 5-8 working days for 9.95; customs fees may apply for orders over 150 EUR. We do not currently ship outside the UK and EU.";
const KB_CARE = "Care: Our stoneware is dishwasher and microwave safe. Cast iron must be hand-washed, dried immediately and lightly oiled after each use; never put it in the dishwasher. Linen napkins and tea towels can be machine washed at 40 degrees and tumble dried on low; they soften with every wash.";
const KB_ACCOUNT = "Accounts: To reset your password, use 'Forgot password' on the login page; the link is valid for 1 hour. If you have lost access to your two-factor device, contact support with your last delivery postcode and the last four digits of the card used, and we will reset two-factor within one working day. Accounts are locked for 30 minutes after 5 failed login attempts.";
const KB_PLUS = "Plus membership: Plus costs 59.00 per year and includes free express delivery on all orders, early access to sales and a 10% birthday discount. You can cancel at any time; unused months are refunded pro rata. Plus is not available for business accounts.";
const KB_GIFT = "Gift cards: Digital gift cards are available from 10 to 200 and are delivered by email within 15 minutes. They are valid for 24 months and can be used across several orders. Gift cards cannot be exchanged for cash or used to buy other gift cards.";

const REPLY: RawCase[] = [
  { id: "reply-01", input: { customer_name: "Priya Raman", question: "I bought a serving board two weeks ago and changed my mind. It's unused. Can I return it and how long does the refund take?", kb_passage: KB_RETURNS } },
  { id: "reply-02", input: { customer_name: "Tom Brennan", question: "You sent me the wrong colour throw. Do I have to pay for the return?", kb_passage: KB_RETURNS } },
  { id: "reply-03", input: { customer_name: "Elif Demir", question: "Do you ship to Istanbul?", kb_passage: KB_SHIPPING } },
  { id: "reply-04", input: { customer_name: "Hannah Schulz", question: "If I order at 1pm today with express, when will it arrive in Manchester?", kb_passage: KB_SHIPPING } },
  { id: "reply-05", input: { customer_name: "Ravi Iyer", question: "Can I put my new cast iron skillet in the dishwasher?", kb_passage: KB_CARE } },
  { id: "reply-06", input: { customer_name: "Julia Brandt", question: "Are the linen tea towels supposed to feel this stiff? Will they get softer?", kb_passage: KB_CARE } },
  { id: "reply-07", input: { customer_name: "Lena Novak", question: "I lost my phone and can't get the 2FA code. How do I get back into my account?", kb_passage: KB_ACCOUNT } },
  { id: "reply-08", input: { customer_name: "Mark Ellison", question: "My account says it's locked. How long until I can try again?", kb_passage: KB_ACCOUNT } },
  { id: "reply-09", input: { customer_name: "Rosa Jimenez", question: "If I join Plus and cancel after 4 months, do I get money back?", kb_passage: KB_PLUS } },
  { id: "reply-10", input: { customer_name: "George Lambert", question: "Can our company account get Plus for free express shipping?", kb_passage: KB_PLUS } },
  { id: "reply-11", input: { customer_name: "Tyler Brooks", question: "Can I use a gift card on more than one order, and does it expire?", kb_passage: KB_GIFT } },
  { id: "reply-12", input: { customer_name: "Mei Lin", question: "Can I pay for part of my order with a gift card and the rest with PayPal?", kb_passage: KB_GIFT } },
];

/** sample-repo file path -> curated cases. The tool-calling agent (app/agent/refund_agent.py) has none: it is not replayable. */
export const GOLD_CASES_BY_FILE: Record<string, RawCase[]> = {
  "app/triage/classify_ticket.py": TRIAGE,
  "src/services/urgency.ts": URGENCY,
  "app/orders/extract_refund.py": REFUND,
  "src/billing/extractInvoice.ts": INVOICE,
  "app/handoff/summarize_conversation.py": HANDOFF,
  "src/replies/draftReply.ts": REPLY,
};

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^(\.\/|\/)+/, "").replace(/^helpdesk-app\//, "");
}

/** Gold-labelled cases for a call site of the bundled sample repo, matched by callSite.file. Empty for any other repo. */
export function getGoldCases(callSite: CallSite): EvalCase[] {
  const raw = GOLD_CASES_BY_FILE[normalizePath(callSite.file)];
  if (!raw) return [];
  return raw.map((c) => ({
    id: c.id,
    callSiteId: callSite.id,
    input: { ...c.input },
    ...(c.gold !== undefined ? { gold: c.gold } : {}),
    source: "gold" as const,
  }));
}
