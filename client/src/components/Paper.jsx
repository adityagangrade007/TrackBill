import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { amountInWords, fmtDate, inr } from "../util";

function upiLink(co, d, amount) {
  const q = {
    pa: co.upi_id,
    pn: co.name,
    am: Number(amount).toFixed(2),
    cu: "INR",
    tn: `${d.number}`,
  };
  return (
    "upi://pay?" +
    Object.entries(q)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
      .join("&")
  );
}

function PayQR({ link }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(link, { margin: 1, width: 240, errorCorrectionLevel: "M" })
      .then((u) => live && setSrc(u))
      .catch(() => live && setSrc(""));
    return () => {
      live = false;
    };
  }, [link]);
  if (!src) return null;
  return (
    <div style={{ marginTop: 14, breakInside: "avoid" }}>
      <div className="small muted">SCAN TO PAY (UPI)</div>
      <img
        src={src}
        alt="UPI payment QR"
        width="110"
        height="110"
        style={{ display: "block" }}
      />
      <div
        style={{
          display: "flex",
          gap: 4,
          flexWrap: "wrap",
          marginTop: 6,
          maxWidth: 190,
        }}
      >
        {["GPay", "PhonePe", "Paytm", "BHIM"].map((n) => (
          <span
            key={n}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 999,
              padding: "1px 8px",
              fontSize: 10.5,
              fontWeight: 600,
              color: "#444",
            }}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  );
}

export default function Paper({ d, cfg, co, balance }) {
  const taxed = d.cgst + d.sgst + d.igst > 0 || d.items.some((l) => l.tax > 0);
  return (
    <div className="paper">
      <h2 className="doctitle">
        {(d.type === "invoice" && co.gst_scheme === "composition"
          ? "Bill of Supply"
          : d.type === "invoice" && co.gst_scheme === "nongst"
            ? "Invoice"
            : cfg.title
        ).toUpperCase()}
      </h2>
      <div className="row between paperhead" style={{ alignItems: "flex-start" }}>
        <div>
          {co.logo && (
            <img
              src={co.logo}
              alt={co.name}
              style={{
                height: 52,
                maxWidth: 180,
                objectFit: "contain",
                display: "block",
                marginBottom: 10,
              }}
            />
          )}
          <div>
            <b style={{ fontSize: 17 }}>{co.name}</b>
            <div className="small muted">
              {[co.address, co.city, co.state, co.pincode]
                .filter(Boolean)
                .join(", ")}
            </div>
            {co.gstin && (
              <div className="small">
                GSTIN: <b>{co.gstin}</b>
              </div>
            )}
            <div className="small muted">
              {[co.phone, co.email].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>
        <div className="right">
          {cfg.payable && (
            <span className={"tag " + d.status}>{d.status.toUpperCase()}</span>
          )}
          <dl className="kv" style={{ marginTop: 12, textAlign: "left" }}>
            <dt>Number</dt>
            <dd>{d.number}</dd>
            <dt>Date</dt>
            <dd>{fmtDate(d.date)}</dd>
            {d.due_date && (
              <>
                <dt>Due</dt>
                <dd>{fmtDate(d.due_date)}</dd>
              </>
            )}
          </dl>
        </div>
      </div>
      <hr
        style={{
          border: 0,
          borderTop: "1px solid var(--line)",
          margin: "22px 0",
        }}
      />
      <div className="grid g2 mb">
        <div>
          <div className="muted small">
            {cfg.party === "vendor" ? "VENDOR" : "BILL TO"}
          </div>
          <b style={{ fontSize: 16 }}>{d.party_name || "Cash / Walk-in"}</b>
          <div className="small muted">{d.party_address}</div>
          {d.party_gstin && <div className="small">GSTIN: {d.party_gstin}</div>}
        </div>
        <div>
          <div className="muted small">PLACE OF SUPPLY</div>
          <b>{d.place_of_supply || "—"}</b>
        </div>
      </div>
      <div style={{ overflow: "auto" }}>
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th>HSN/SAC</th>
              <th className="right">Qty</th>
              <th className="right">Rate</th>
              <th className="right">Disc</th>
              <th className="right">Taxable</th>
              {taxed && <th className="right">GST</th>}
              <th className="right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {d.items.map((l, i) => (
              <tr key={l.id}>
                <td>{i + 1}</td>
                <td>{l.name}</td>
                <td>{l.hsn}</td>
                <td className="right">
                  {l.qty} {l.unit}
                </td>
                <td className="right">{inr(l.rate)}</td>
                <td className="right">
                  {l.discount_pct ? l.discount_pct + "%" : "—"}
                </td>
                <td className="right">{inr(l.taxable)}</td>
                {taxed && (
                  <td className="right">
                    <span>
                      {inr(l.tax)}
                      <span className="small muted gstpct"> ({l.gst_rate}%)</span>
                    </span>
                  </td>
                )}
                <td className="right">{inr(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid g2 mt">
        <div>
          <div className="small muted">AMOUNT IN WORDS</div>
          <b className="small">{amountInWords(d.total)}</b>
          {co.bank_details && (
            <div style={{ marginTop: 14 }}>
              <div className="small muted">BANK DETAILS</div>
              <div className="small" style={{ whiteSpace: "pre-line" }}>
                {co.bank_details}
              </div>
            </div>
          )}
          {cfg.payable &&
            cfg.party === "customer" &&
            co.upi_id &&
            balance > 0 &&
            d.status !== "cancelled" && (
              <PayQR link={upiLink(co, d, balance)} />
            )}
          {d.irn && (
            <div style={{ marginTop: 14 }}>
              <div className="small muted">IRN (demo)</div>
              <code style={{ fontSize: 11, wordBreak: "break-all" }}>
                {d.irn}
              </code>
            </div>
          )}
          {d.eway_no && (
            <div style={{ marginTop: 8 }}>
              <div className="small muted">E-WAY BILL NO. (demo)</div>
              <b>{d.eway_no}</b>
            </div>
          )}
        </div>
        <div className="totals" style={{ width: "100%" }}>
          <div>
            <span>Subtotal</span>
            <span>{inr(d.subtotal)}</span>
          </div>
          {d.discount_total > 0 && (
            <div>
              <span>Discount</span>
              <span>− {inr(d.discount_total)}</span>
            </div>
          )}
          <div>
            <span>Taxable value</span>
            <span>{inr(d.taxable)}</span>
          </div>
          {d.cgst + d.sgst + d.igst === 0 ? null : d.igst > 0 ? (
            <div>
              <span>IGST</span>
              <span>{inr(d.igst)}</span>
            </div>
          ) : (
            <>
              <div>
                <span>CGST</span>
                <span>{inr(d.cgst)}</span>
              </div>
              <div>
                <span>SGST</span>
                <span>{inr(d.sgst)}</span>
              </div>
            </>
          )}
          {d.round_off !== 0 && (
            <div>
              <span>Round off</span>
              <span>{inr(d.round_off)}</span>
            </div>
          )}
          <div className="grand">
            <span>Total</span>
            <span>{inr(d.total)}</span>
          </div>
          {cfg.payable && (
            <>
              <div>
                <span>Paid</span>
                <span>{inr(d.paid)}</span>
              </div>
              <div>
                <b>Balance due</b>
                <b>{inr(balance)}</b>
              </div>
            </>
          )}
        </div>
      </div>
      {(d.notes || d.terms) && (
        <div className="small muted" style={{ marginTop: 22 }}>
          {d.notes && (
            <p style={{ margin: "0 0 8px" }}>
              <b>Notes:</b> {d.notes}
            </p>
          )}
          {d.terms && (
            <p style={{ margin: 0, whiteSpace: "pre-line" }}>
              <b>Terms:</b> {d.terms}
            </p>
          )}
        </div>
      )}
      <div className="right small muted" style={{ marginTop: 40 }}>
        For <b>{co.name}</b>
        {co.stamp ? (
          <img className="stamp" src={co.stamp} alt="Company stamp" />
        ) : (
          <>
            <br />
            <br />
          </>
        )}
        <div>Authorised signatory</div>
      </div>
    </div>
  );
}
