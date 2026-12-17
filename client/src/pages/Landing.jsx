import { Link } from "react-router-dom";
import { getToken } from "../api";
import Icon from "../components/Icon";
import Logo from "../components/Logo";
import GetApp from "../components/GetApp";

const YEAR = new Date().getFullYear();

const features = [
  [
    "invoice",
    "GST tax invoices",
    "Automatic CGST/SGST or IGST based on place of supply, HSN/SAC codes, discounts and amount in words.",
  ],
  [
    "package",
    "Inventory management",
    "Stock rises with purchase bills and falls with invoices. Get low-stock alerts before you run out.",
  ],
  [
    "wallet",
    "Payment tracking",
    "Record full or part payments, see who owes you, and watch overdue dues by age.",
  ],
  [
    "quote",
    "Quotations & proforma",
    "Send a quote, win the deal, convert to an invoice in one click.",
  ],
  [
    "truck",
    "Delivery challans",
    "Dispatch goods with a challan and bill later — no re-typing.",
  ],
  [
    "cart",
    "Purchase orders & bills",
    "Order from vendors, convert to a purchase bill and keep input tax credit organised.",
  ],
  [
    "undo",
    "Credit & debit notes",
    "Handle returns and adjustments cleanly, with stock and tax adjusted automatically.",
  ],
  [
    "chart",
    "GST & business reports",
    "Output vs input tax, rate-wise and HSN summaries, B2B list, outstanding and stock reports.",
  ],
  [
    "filecheck",
    "E-invoice & e-way bill",
    "Generate IRN and e-way details from the invoice screen (demo mode until portal credentials are linked).",
  ],
];
const steps = [
  [
    "Add your business",
    "Enter your name, GSTIN, address and bank details once.",
  ],
  [
    "Add customers & items",
    "Save parties, products or services with prices and GST rates.",
  ],
  [
    "Create an invoice",
    "Pick a customer and items. Tax is calculated for you.",
  ],
  ["Track payments", "Record receipts and see balances and reports instantly."],
];
const faqs = [
  [
    "Is TrackBill free?",
    "Yes. The Free plan lets you create invoices, manage customers and items and view basic reports with no card required.",
  ],
  [
    "Does it handle CGST, SGST and IGST?",
    "Yes. If your state and the place of supply match, tax is split into CGST and SGST; otherwise IGST is applied.",
  ],
  [
    "Can I print or save invoices as PDF?",
    "Open any document and click Print / PDF, then choose Save as PDF in your browser.",
  ],
  [
    "Are e-invoice and e-way bill real?",
    "The current build generates demo IRN and e-way numbers so you can test the workflow. Filing with the GST portal requires your portal credentials and an API provider.",
  ],
];

export default function Landing() {
  return (
    <div>
      <div className="l-nav">
        <div className="l-in">
          <Link to="/" className="brand">
            <Logo /> TrackBill
          </Link>
          <nav>
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="row">
            {getToken() ? (
              <Link to="/app" className="btn primary">
                Go to dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn">
                  Log in
                </Link>
                <Link to="/signup" className="btn primary">
                  Sign up free
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      <section className="hero">
        <div className="l-in">
          <div>
            <span
              className="badge"
              style={{ background: "#e0e7ff", color: "#4338ca" }}
            >
              GST BILLING FOR INDIAN BUSINESSES
            </span>
            <h1 style={{ marginTop: 16 }}>
              Billing that <em>keeps track</em> of everything.
            </h1>
            <p className="lead">
              Create GST invoices, manage stock, record payments and see what
              you are owed — all from your browser.
            </p>
            <div className="row wrap">
              <Link to="/signup" className="btn primary lg">
                Start free <Icon name="right" size={16} />
              </Link>
              <a href="#features" className="btn lg">
                See features
              </a>
            </div>
            <GetApp />
            <div className="chips">
              <span>GST invoices</span>
              <span>Inventory</span>
              <span>Payments</span>
              <span>E-invoice</span>
              <span>E-way bill</span>
              <span>Delivery challan</span>
              <span>Credit &amp; debit notes</span>
            </div>
          </div>
          <div className="mock">
            <div className="scr">
              <div className="grid g3">
                {[
                  ["Sales this month", "₹4,82,300"],
                  ["To receive", "₹1,26,450"],
                  ["To pay", "₹58,900"],
                ].map(([l, v]) => (
                  <div className="card" key={l} style={{ padding: 12 }}>
                    <div className="muted small">{l}</div>
                    <b style={{ fontSize: 17 }}>{v}</b>
                  </div>
                ))}
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div className="bars" style={{ height: 110 }}>
                  {[40, 62, 48, 80, 66, 95].map((h, i) => (
                    <div className="col" key={i}>
                      <div className="pair">
                        <div className="b s" style={{ height: h + "%" }} />
                        <div
                          className="b p"
                          style={{ height: h * 0.6 + "%" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="card" style={{ padding: 0 }}>
                <table>
                  <tbody>
                    {[
                      ["INV/26-27/0012", "Ajay Sales", "₹70,800", "paid"],
                      ["INV/26-27/0013", "Nair Traders", "₹23,600", "partial"],
                      ["INV/26-27/0014", "Metro Stores", "₹11,800", "unpaid"],
                    ].map((r) => (
                      <tr key={r[0]}>
                        <td className="small">{r[0]}</td>
                        <td className="small">{r[1]}</td>
                        <td className="small right">{r[2]}</td>
                        <td>
                          <span className={"badge " + r[3]}>{r[3]}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="sec alt">
        <div className="l-in">
          <span className="eyebrow">Built for everyday business</span>
          <h2 className="t">Who is TrackBill for?</h2>
          <p className="s">
            Keep customers, invoices, stock and payments together in one place.
          </p>
          <div className="grid g4">
            {[
              [
                "store",
                "Retailers",
                "Sales invoices, item records and customer payments.",
              ],
              [
                "building",
                "Wholesalers",
                "Customer and vendor records, purchase bills, stock movement.",
              ],
              [
                "briefcase",
                "Service businesses",
                "Quotations and invoices for services, with dues follow-up.",
              ],
              [
                "calculator",
                "Accountants",
                "GST summaries, B2B lists and client statements.",
              ],
            ].map(([i, t, d]) => (
              <div className="card feat" key={t}>
                <div className="ic">
                  <Icon name={i} size={22} />
                </div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sec" id="features">
        <div className="l-in">
          <span className="eyebrow">Features</span>
          <h2 className="t">Every document and report you need</h2>
          <p className="s">
            From quotation to payment, TrackBill covers the full billing cycle.
          </p>
          <div className="grid g3">
            {features.map(([i, t, d]) => (
              <div className="card feat" key={t}>
                <div className="ic">
                  <Icon name={i} size={22} />
                </div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sec alt" id="how">
        <div className="l-in">
          <span className="eyebrow">Four simple steps</span>
          <h2 className="t">From setup to payment tracking</h2>
          <p className="s">Be ready to bill your first customer in minutes.</p>
          <div className="grid g4">
            {steps.map(([t, d], i) => (
              <div className="card step" key={t}>
                <div className="n">{i + 1}</div>
                <h3>{t}</h3>
                <p className="muted" style={{ margin: "6px 0 0" }}>
                  {d}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sec" id="pricing">
        <div className="l-in">
          <span className="eyebrow">Pricing</span>
          <h2 className="t">Start free, grow when you are ready</h2>
          <p className="s">
            Sample plans for this demo build — no payment is collected.
          </p>
          <div className="grid g3">
            {[
              [
                "Free",
                "₹0",
                "/ forever",
                [
                  "20 documents per month",
                  "1 user",
                  "Customers, vendors & items",
                  "Basic reports",
                  "Print / PDF",
                ],
                false,
              ],
              [
                "Business",
                "₹2,999",
                "/ year",
                [
                  "Unlimited documents",
                  "Purchases, inventory & accounting books",
                  "GST reports & GSTR-1 / 3B",
                  "Recurring invoices & bill scan",
                  "Up to 2 users",
                  "Priority support",
                ],
                true,
              ],
              [
                "Pro",
                "₹5,999",
                "/ year",
                [
                  "Everything in Business",
                  "E-invoice & e-way bill",
                  "Up to 5 users",
                  "Data export & backup",
                  "Activity log",
                ],
                false,
              ],
            ].map(([n, p, per, li, hot]) => (
              <div key={n} className={"card price" + (hot ? " hot" : "")}>
                {hot && <span className="pill">Most popular</span>}
                <h3>{n}</h3>
                <div className="amt">{p}</div>
                <span className="muted small">{per}</span>
                <ul>
                  {li.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
                <Link
                  to="/signup"
                  className={"btn " + (hot ? "primary" : "")}
                  style={{ width: "100%" }}
                >
                  Get started
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="sec alt" id="faq">
        <div className="l-in" style={{ maxWidth: 760 }}>
          <span className="eyebrow">FAQ</span>
          <h2 className="t mb">Questions, answered</h2>
          {faqs.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="cta">
        <h2>Create GST invoices in minutes</h2>
        <p>Free to start. No credit card needed.</p>
        <Link
          to="/signup"
          className="btn lg"
          style={{ background: "#fff", color: "#4338ca" }}
        >
          Start billing today
        </Link>
      </section>

      <footer className="l-foot">
        <div className="l-in">
          <div className="cols">
            <div>
              <div
                className="brand"
                style={{ color: "#fff", marginBottom: 12 }}
              >
                <Logo /> TrackBill
              </div>
              <p style={{ margin: 0, maxWidth: 300 }}>
                GST billing, inventory and payment tracking for small
                businesses.
              </p>
            </div>
            <div>
              <h5>Product</h5>
              <a href="#features">Features</a>
              <a href="#pricing">Pricing</a>
              <a href="#faq">FAQ</a>
            </div>
            <div>
              <h5>Documents</h5>
              <span>GST invoice</span>
              <span style={{ display: "block" }}>Quotation</span>
              <span style={{ display: "block" }}>Delivery challan</span>
            </div>
            <div>
              <h5>Account</h5>
              <Link to="/login">Log in</Link>
              <Link to="/signup">Sign up</Link>
            </div>
          </div>
          <p
            className="small"
            style={{
              marginTop: 30,
              borderTop: "1px solid #1e293b",
              paddingTop: 18,
            }}
          >
            © {YEAR} TrackBill. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}
