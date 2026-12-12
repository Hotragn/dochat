/** Generates the fictional sample documents in samples/. Run: npm run samples -w server */
import fs from "node:fs";
import path from "node:path";
import { writePdf, type Block } from "./pdfwriter.js";

const OUT = path.resolve(process.cwd(), process.cwd().endsWith("server") ? "../samples" : "samples");
fs.mkdirSync(path.join(OUT, "updated"), { recursive: true });

// ---------------------------------------------------------------- travel policy (v1 and v2)
function travelPolicy(v2: boolean): Block[] {
  const perDiem = v2
    ? [["New York", "95", "310"], ["London", "90", "285"], ["Singapore", "80", "260"], ["Berlin", "70", "210"], ["All other cities", "60", "180"]]
    : [["New York", "85", "290"], ["London", "80", "270"], ["Singapore", "75", "240"], ["Berlin", "65", "195"], ["All other cities", "55", "165"]];
  return [
    { h: "Northwind Analytics Travel and Expense Policy" },
    { p: `Policy owner: Finance Operations. Effective date: ${v2 ? "1 March 2027" : "1 September 2026"}. Version ${v2 ? "4.0" : "3.1"}. This policy applies to all employees, contractors and interns who travel or spend money on behalf of Northwind Analytics.` },
    { h: "1. Purpose" },
    { p: "The purpose of this policy is to make business travel safe, fair and predictable. Employees should neither gain nor lose money because they travelled for work. When this policy does not cover a situation, ask Finance Operations before you spend, not after." },
    { h: "2. Booking Travel" },
    { p: "All flights, trains and hotels must be booked through the company travel portal at least 14 days before departure when possible. Bookings made less than 7 days before departure need written approval from your manager." },
    { p: `Economy class is required for flights shorter than ${v2 ? "8" : "6"} hours. Premium economy may be booked for flights of ${v2 ? "8" : "6"} hours or longer. Business class requires approval from a vice president and is only allowed for flights longer than 10 hours.` },
    { h: "3. Daily Allowances" },
    { p: "Meals and incidental expenses are reimbursed up to the daily allowance for the destination city. Hotel costs are reimbursed up to the nightly cap. Amounts are in US dollars and include taxes and tips." },
    { table: [["City", "Meals per day (USD)", "Hotel cap per night (USD)"], ...perDiem], cols: [0, 170, 330] },
    { p: "If a hotel costs more than the nightly cap because of a conference or a city-wide event, attach the conference rate notice to your claim and the excess will be reviewed by Finance Operations." },
    { h: "4. Ground Transport and Mileage" },
    { p: `Use public transport or shared rides where practical. Taxis are reimbursed when public transport is unavailable or unsafe, or between 10pm and 6am. Personal car use is reimbursed at ${v2 ? "0.70" : "0.67"} USD per mile, up to 400 miles per trip. Parking and tolls are reimbursed with receipts.` },
    { h: "5. Approval Limits" },
    { table: [["Expense amount (USD)", "Who approves"], ["Up to 500", "Line manager"], ["501 to 5,000", "Department head"], ["5,001 to 25,000", "Vice president"], ["Over 25,000", "Chief Financial Officer"]], cols: [0, 200] },
    { h: "6. What Is Not Covered" },
    { p: "The following are not reimbursable under any circumstances:" },
    { bullets: ["Alcohol, except at a client dinner approved in advance by a department head.", "Fines, including parking and speeding tickets.", "Upgrades to flights, hotel rooms or rental cars that you chose for personal comfort.", "Travel insurance bought separately; employees are covered by the company policy.", "Expenses for a spouse, partner, family member or friend travelling with you.", "Loyalty programme fees and lost-baggage charges for luggage you chose not to insure."] },
    { h: "7. Submitting Claims" },
    { p: `Submit expense claims in the finance system within ${v2 ? "45" : "30"} days of the end of the trip. Claims submitted later than ${v2 ? "90" : "60"} days after the trip will not be paid. Every expense over 25 USD needs an itemised receipt. Lost receipts must be explained in a signed missing-receipt form; no more than two missing-receipt forms are accepted per year.` },
    { p: "Approved claims are paid with the next payroll run. Corporate card statements must be reconciled by the 5th working day of the following month." },
    { h: "8. Exceptions and Questions" },
    { p: "Exceptions to this policy must be approved in writing by the Chief Financial Officer before the expense is incurred. Questions go to Finance Operations at the internal help desk. Repeated or deliberate breaches of this policy may lead to disciplinary action." },
  ];
}

const policy = (v2: boolean) =>
  writePdf({
    header: "Northwind Analytics | Travel and Expense Policy | Internal",
    footer: (p, n) => `Version ${v2 ? "4.0" : "3.1"} - Page ${p} of ${n}`,
    blocks: travelPolicy(v2),
  });

// ---------------------------------------------------------------- services contract
const contract = writePdf({
  header: "Master Services Agreement - Brightline Studio Ltd and Kestrel Foods Inc.",
  footer: (p, n) => `MSA-2027-014 | Confidential | Page ${p} of ${n}`,
  blocks: [
    { h: "Master Services Agreement" },
    { p: "This Master Services Agreement (the Agreement) is made on 18 January 2027 between Brightline Studio Ltd, a design agency registered in Manchester, United Kingdom (the Agency), and Kestrel Foods Inc., a food producer registered in Portland, Oregon (the Client)." },
    { h: "1. Term" },
    { p: "The Agreement starts on 1 February 2027 (the Effective Date) and runs for an initial term of 24 months, ending on 31 January 2029. It renews automatically for further periods of 12 months unless either party gives written notice of non-renewal at least 90 days before the end of the current term." },
    { h: "2. Services" },
    { p: "The Agency will provide brand design, packaging design and website maintenance services as described in each Statement of Work. Each Statement of Work must be signed by both parties before work starts. If a Statement of Work conflicts with this Agreement, this Agreement prevails unless the Statement of Work expressly says otherwise." },
    { h: "3. Fees" },
    { table: [["Item", "Amount", "Billing"], ["Monthly retainer", "USD 8,500", "Invoiced on the 1st of each month"], ["Additional design hours", "USD 120 per hour", "Invoiced monthly in arrears"], ["Rush work (under 48 hours)", "USD 180 per hour", "Invoiced monthly in arrears"], ["Packaging print proofs", "At cost plus 10%", "Invoiced on delivery"]], cols: [0, 175, 300] },
    { p: "The retainer covers up to 60 design hours per month. Unused hours do not roll over to the next month. Fees will increase by no more than 4% at each renewal, with at least 60 days written notice." },
    { h: "4. Payment Terms" },
    { p: "The Client will pay each invoice within 30 days of the invoice date. Late payments carry interest of 1.5% per month from the due date until paid. If an invoice remains unpaid 45 days after its due date, the Agency may suspend the services after giving 10 days written notice." },
    { h: "5. Key Dates" },
    { table: [["Milestone", "Date"], ["Agreement signed", "18 January 2027"], ["Effective Date", "1 February 2027"], ["Brand guidelines delivered", "15 April 2027"], ["Packaging redesign launch", "1 September 2027"], ["Last day to give notice of non-renewal", "2 November 2028"], ["End of initial term", "31 January 2029"]], cols: [0, 280] },
    { h: "6. Intellectual Property" },
    { p: "On full payment of the relevant invoices, the Agency assigns to the Client all rights in the final deliverables. The Agency keeps ownership of its pre-existing tools, templates and unused concepts, and may show the final deliverables in its portfolio 6 months after public launch unless the Client objects in writing." },
    { h: "7. Confidentiality" },
    { p: "Each party will keep the other party's confidential information secret and use it only to perform this Agreement. This obligation lasts during the Agreement and for 3 years after it ends. It does not apply to information that is public, already known to the receiving party, or required to be disclosed by law." },
    { h: "8. Liability" },
    { p: "Neither party is liable for indirect or consequential loss, including loss of profit. Each party's total liability under this Agreement in any 12 month period is capped at the total fees paid by the Client in that period, except for breach of confidentiality, which is capped at USD 250,000." },
    { h: "9. Termination" },
    { p: "Either party may terminate this Agreement for convenience by giving 60 days written notice. Either party may terminate immediately by written notice if the other party commits a material breach and does not fix it within 30 days of being asked to. On termination the Client pays for all services performed up to the termination date." },
    { h: "10. Governing Law" },
    { p: "This Agreement is governed by the laws of England and Wales. The parties will try to settle any dispute by good-faith negotiation for 30 days before starting court proceedings." },
    { p: "Signed for Brightline Studio Ltd by Amara Okafor, Managing Director. Signed for Kestrel Foods Inc. by Daniel Reyes, Chief Operating Officer." },
  ],
});

// ---------------------------------------------------------------- product manual (Markdown)
const manual = `# Aurora S2 Espresso Machine: User Manual

Model AS2-230. Read this manual before first use and keep it for reference.

## Safety

- Always place the machine on a flat, dry surface at least 10 cm from walls.
- Never immerse the machine, the power cord or the plug in water.
- The steam wand and the group head get hot. Do not touch them during or right after brewing.
- Unplug the machine before cleaning and when it is not used for a long time.

## What Is in the Box

| Part | Quantity |
|------|----------|
| Aurora S2 machine | 1 |
| Portafilter with single and double baskets | 1 |
| Tamper | 1 |
| Milk jug, 350 ml | 1 |
| Descaling powder sachets | 2 |

## First Use

1. Fill the water tank with fresh cold water up to the MAX line (1.8 litres).
2. Press the power button. The light blinks while the machine heats up, which takes about 45 seconds.
3. When the light stays on, run one empty shot to rinse the system.

## Brewing Espresso

Use 18 grams of finely ground coffee in the double basket and tamp it firmly and evenly.
A good double shot takes 25 to 30 seconds and gives about 36 grams of espresso.
If the shot runs faster than 20 seconds, grind finer. If it takes longer than 35 seconds, grind coarser.

## Steaming Milk

Purge the steam wand for 2 seconds before and after every use. Hold the wand tip just below the surface of the milk until the jug feels hot to the touch, about 60 to 65 degrees Celsius. Do not steam milk above 70 degrees Celsius.

## Cleaning and Descaling

Wipe the steam wand after every use. Rinse the portafilter and baskets daily.
Descale the machine every 2 months, or every month if your water is hard.
To descale, dissolve one sachet of descaling powder in 1 litre of warm water, pour it into the tank and hold the power and steam buttons together for 5 seconds. The cycle takes about 25 minutes. Rinse the tank and run two full tanks of clean water afterwards.

Do not use vinegar to descale: it damages the seals and voids the warranty.

## Error Codes

| Code | Meaning | What to do |
|------|---------|------------|
| E01 | Water tank empty | Refill the tank and press the power button |
| E02 | Overheating | Unplug for 30 minutes, then restart |
| E03 | Pump blocked | Descale the machine; contact support if it repeats |
| E04 | Temperature sensor fault | Contact support; do not use the machine |
| E05 | Descaling due | Run the descaling cycle |

## Warranty

The Aurora S2 has a 2 year limited warranty from the date of purchase covering manufacturing defects.
The warranty does not cover damage from limescale, use of vinegar, commercial use, or repairs made by anyone other than an authorised service centre.
To make a claim, contact support with your proof of purchase and the serial number printed under the drip tray.
`;

fs.writeFileSync(path.join(OUT, "travel-expense-policy.pdf"), policy(false));
fs.writeFileSync(path.join(OUT, "updated", "travel-expense-policy.pdf"), policy(true));
fs.writeFileSync(path.join(OUT, "service-agreement.pdf"), contract);
fs.writeFileSync(path.join(OUT, "espresso-machine-manual.md"), manual);
fs.writeFileSync(
  path.join(OUT, "index.json"),
  JSON.stringify(
    [
      {
        name: "travel-expense-policy.pdf", file: "travel-expense-policy.pdf",
        title: "Travel and expense policy",
        description: "A company policy with rate tables, approval limits, exclusions and deadlines.",
        questions: ["What is the hotel cap per night in London?", "What expenses are not reimbursable?", "How long do I have to submit an expense claim?"],
      },
      {
        name: "service-agreement.pdf", file: "service-agreement.pdf",
        title: "Services contract",
        description: "A two-party agreement with fees, payment terms, key dates and termination rules.",
        questions: ["What is the monthly retainer?", "When is the last day to give notice of non-renewal?", "What happens if an invoice is paid late?"],
      },
      {
        name: "espresso-machine-manual.md", file: "espresso-machine-manual.md",
        title: "Product manual (Markdown)",
        description: "An appliance manual with setup steps, an error-code table and warranty terms.",
        questions: ["What does error code E03 mean?", "How often should I descale the machine?", "Does the warranty cover damage from vinegar?"],
      },
    ],
    null,
    2,
  ) + "\n",
);
console.log(`Wrote samples to ${OUT}`);
