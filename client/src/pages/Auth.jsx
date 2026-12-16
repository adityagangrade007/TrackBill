import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import Icon from "../components/Icon";
import PasswordInput from "../components/PasswordInput";
import Logo from "../components/Logo";
import GetApp from "../components/GetApp";

function Shell({ title, sub, children, foot }) {
  return (
    <div className="authwrap">
      <div className="authside">
        <Link to="/" className="brand" style={{ color: "#fff" }}>
          <Logo /> TrackBill
        </Link>
        <div>
          <h2>Bill faster. Track every rupee.</h2>
          <ul>
            <li>
              <Icon name="check" /> GST-ready invoices with CGST / SGST / IGST
            </li>
            <li>
              <Icon name="check" /> Inventory that updates itself with every
              bill
            </li>
            <li>
              <Icon name="check" /> Payments, dues and GST summaries in one
              place
            </li>
          </ul>
        </div>
        <span className="small" style={{ opacity: 0.7 }}>
          Free to start. No card needed.
        </span>
      </div>
      <div className="authform">
        <div style={{ width: "100%", maxWidth: 400 }}>
          <Link to="/" className="brand authlogo">
            <Logo /> TrackBill
          </Link>
          <h1 style={{ fontSize: 28 }}>{title}</h1>
          <p className="muted mb">{sub}</p>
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
          New here? <Link to="/signup">Create a free account</Link>
        </>
      }
    >
      <form onSubmit={submit} className="grid">
        {(err || notice) && <div className="alert err">{err || notice}</div>}
        <div>
          <label className="f">Email</label>
          <input
            type="email"
            required
            autoFocus
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        <div>
          <label className="f">Password</label>
          <PasswordInput
            required
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
        </div>
        <button className="btn primary lg" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </button>
      </form>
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
          Already have an account? <Link to="/login">Log in</Link>
        </>
      }
    >
      <form onSubmit={submit} className="grid">
        {err && <div className="alert err">{err}</div>}
        <div>
          <label className="f">Your name</label>
          <input required autoFocus value={f.name} onChange={set("name")} />
        </div>
        <div>
          <label className="f">Business name</label>
          <input required value={f.company} onChange={set("company")} />
        </div>
        <div>
          <label className="f">Email</label>
          <input
            type="email"
            required
            value={f.email}
            onChange={set("email")}
          />
        </div>
        <div>
          <label className="f">Password (min 6 characters)</label>
          <PasswordInput
            autoComplete="new-password"
            required
            minLength={6}
            value={f.password}
            onChange={set("password")}
          />
        </div>
        <button className="btn primary lg" disabled={busy}>
          {busy ? "Creating…" : "Create free account"}
        </button>
      </form>
    </Shell>
  );
}
