# Demo script (about 7 minutes)

Setup: `npm run dev` with the real providers configured in `.env` (see README). Open `http://localhost:5173` in a phone-sized window. Allow the microphone if you want to show voice.

Say up front: **"Anything marked नमूना / Sample is sample data. PMEGP and Mudra rules were checked against the official documents on 30 December 2026; interest rate and loan period are planning assumptions."**

1. **Login page, language.** Tap **हिंदी**: every word on screen is Devanagari. Tap **English**: no Hindi words. Choose हिंदी and **sign up** with a phone number and password.
2. **Dashboard.** Before registration it only shows **अपना कारोबार दर्ज करें** (register your business).
3. **Registration by form.** Fill the 7 sections: name and age, business type (tailoring), location, machines (e.g. an embroidery machine ₹1,50,000), monthly costs, prices, expected sales. Show that empty or wrong values are flagged. Submit.
   - Optional: switch to the **chat** tab instead. Answer by typing or by holding the mic; each answer is read back with big हाँ / नहीं buttons. The same profile fills in, and the form later shows the chat answers.
4. **Dashboard after registration.** Verdict (e.g. छोटे लोन के साथ तैयार, ready with a smaller loan) and four cards.
5. **आपकी योजनाएँ (Schemes).** Eligible schemes and the Mudra category, subsidy and own contribution, document checklist, to-do list. Ask: "किशोर लोन की सीमा क्या है?" — the answer quotes the official MUDRA FAQ with its source. Ask something off-topic: it says it was not found and to ask the DIC office.
6. **अपना कारोबार जानें (Know your business).** Project cost, loan, EMI, break-even, daily sales needed, stress tests. Tap **सुनें** to hear the summary. Quotation check: photos are off (no vision model), so tap a sample quotation or type one in. Download the project report and the handover brief PDFs (in Hindi).
7. **बढ़त (Growth).** Monthly cash and yearly sales/profit charts (tap a bar, or open the table view). Enter this week's sales: status (on track / watch / at risk) and one fix. **नमूना हफ़्ते जोड़ें** adds sample weeks (labelled).
8. **बैंक इंटरव्यू की तैयारी (Interview practice).** Answer the loan officer's questions; each answer gets a rating, feedback and one tip.
9. **Switch to English** in the top bar: the whole app, the AI texts and the PDFs switch. Log out and back in: English is remembered.
10. **प्रोफ़ाइल → delete account**: everything for this user is removed.

## If something goes wrong

- **Microphone blocked or voice off:** every input has a text box.
- **An AI text looks generic:** it fell back to the fixed template (rate limit on the free LLM tier). Wait a few seconds and reload.
