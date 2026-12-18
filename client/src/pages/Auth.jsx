import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { api } from "../api";
import { LANGS, getLang, setLang, t, useLang } from "../i18n";
import Icon from "../components/Icon";
import PasswordInput from "../components/PasswordInput";
import Logo from "../components/Logo";
import GetApp from "../components/GetApp";

function Shell({ title, sub, children, foot }) {
  useLang();
  return (
    <div className="authwrap">
      <div className="authside">
        <Link to="/" className="brand" style={{ color: "#fff" }}>
          <Logo /> TrackBill
        </Link>
        <div>
          <h2>{t('Bill faster. Track every rupee.')}</h2>
          <ul>
            <li>
              <Icon name="check" /> {t('GST-ready invoices with CGST / SGST / IGST')}
            </li>
            <li>
              <Icon name="check" /> {t('Inventory that updates itself with every bill')}
            </li>
            <li>
              <Icon name="check" /> {t('Payments, dues and GST summaries in one place')}
            </li>
          </ul>
        </div>
        <span className="small" style={{ opacity: 0.7 }}>
          {t('Free to start. No card needed.')}
        </span>
      </div>
      <div className="authform">
        <div style={{ width: "100%", maxWidth: 400 }}>
          <Link to="/" className="brand authlogo">
            <Logo /> TrackBill
          </Link>
          <div className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
            {LANGS.map(([k, l]) => (
              <button key={k} type="button" className={"btn sm " + (getLang() === k ? "primary" : "")} onClick={() => setLang(k)}>{l}</button>
            ))}
          </div>
          <h1 style={{ fontSize: 28 }}>{t(title)}</h1>
          <p className="muted mb">{t(sub)}</p>
          {children}
          <p className="muted center mt">{foot}</p>
          <GetApp center />
        </div>
      </div>
    </div>
  );
}

function useSubmit(fn) {
  const [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await fn();
      nav("/app");
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  };
  return { err, busy, submit };
}

export function Login() {
  const { login } = useAuth();
  const [f, setF] = useState({ email: "", password: "" });
  const [notice] = useState(() => {
    const n = sessionStorage.getItem("tb_notice");
    sessionStorage.removeItem("tb_notice");
    return n;
  });
  const { err, busy, submit } = useSubmit(() => login("/auth/login", f));
  return (
    <Shell
      title="Welcome back"
      sub="Log in to your TrackBill account."
      foot={
        <>
          {t('New here?')} <Link to="/signup">{t('Create a free account')}</Link>
        </>
      }
    >
      <form onSubmit={submit} className="grid">
        {(err || notice) && <div className="alert err">{err || notice}</div>}
        <div>
          <label className="f">{t('Email')}</label>
          <input
            type="email"
            required
            autoFocus
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        <div>
          <label className="f">{t('Password')}</label>
          <PasswordInput
            required
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
        </div>
        <div style={{ textAlign: "right", marginTop: -6 }}>
          <Link to="/forgot-password" className="small">{t('Forgot password?')}</Link>
        </div>
        <button className="btn primary lg" disabled={busy}>
          {busy ? t("Logging in…") : t("Log in")}
        </button>
      </form>
    </Shell>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [sent, setSent] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await api.post("/auth/forgot", { email }); setSent(true); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Shell title="Forgot password?" sub="We will email you a link to choose a new one." foot={<Link to="/login">{t('Back to log in')}</Link>}>
      {sent ? (
        <div className="alert ok">If an account exists for <b>{email}</b>, a reset link is on its way. It works for 1 hour. Check your spam folder too.</div>
      ) : (
        <form onSubmit={submit} className="grid">
          {err && <div className="alert err">{err}</div>}
          <div><label className="f">{t('Email')}</label><input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <button className="btn primary lg" disabled={busy}>{busy ? t("Sending…") : t("Send reset link")}</button>
        </form>
      )}
    </Shell>
  );
}

export function ResetPassword() {
  const token = new URLSearchParams(window.location.search).get("token") || "";
  const [pw, setPw] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await api.post("/auth/reset", { token, password: pw }); setDone(true); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <Shell title="Choose a new password" sub="Use at least 6 characters." foot={<Link to="/login">{t('Back to log in')}</Link>}>
      {done ? (
        <div className="grid"><div className="alert ok">{t('Your password has been changed.')}</div><Link to="/login" className="btn primary lg" style={{ textAlign: "center" }}>{t('Log in')}</Link></div>
      ) : (
        <form onSubmit={submit} className="grid">
          {err && <div className="alert err">{err}</div>}
          <div><label className="f">{t('New password')}</label><PasswordInput required minLength={6} autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
          <button className="btn primary lg" disabled={busy || !token}>{busy ? t("Saving…") : t("Change password")}</button>
        </form>
      )}
    </Shell>
  );
}

export function Signup() {
  const { login } = useAuth();
  const [f, setF] = useState({
    name: "",
    company: "",
    email: "",
    password: "",
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const { err, busy, submit } = useSubmit(() => login("/auth/register", f));
  return (
    <Shell
      title="Create your account"
      sub="Set up your business in under a minute."
      foot={
        <>
          {t('Already have an account?')} <Link to="/login">{t('Log in')}</Link>
        </>
      }
    >
      <form onSubmit={submit} className="grid">
        {err && <div className="alert err">{err}</div>}
        <div>
          <label className="f">{t('Your name')}</label>
          <input required autoFocus value={f.name} onChange={set("name")} />
        </div>
        <div>
          <label className="f">{t('Business name')}</label>
          <input required value={f.company} onChange={set("company")} />
        </div>
        <div>
          <label className="f">{t('Email')}</label>
          <input
            type="email"
            required
            value={f.email}
            onChange={set("email")}
          />
        </div>
        <div>
          <label className="f">{t('Password (min 6 characters)')}</label>
          <PasswordInput
            autoComplete="new-password"
            required
            minLength={6}
            value={f.password}
            onChange={set("password")}
          />
        </div>
        <button className="btn primary lg" disabled={busy}>
          {busy ? t("Creating…") : t("Create free account")}
        </button>
      </form>
    </Shell>
  );
}
