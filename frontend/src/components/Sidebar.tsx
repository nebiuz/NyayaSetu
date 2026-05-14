type View = "home" | "workspace" | "verify" | "dashboard";

type Props = {
  view: View;
  hasDoc: boolean;
  onNavigate: (view: View) => void;
};

export function Sidebar({ view, hasDoc, onNavigate }: Props) {
  return (
    <aside className="sidebar">
      <div className="sidebar-logo" title="NyayaSetu">
        <Scales />
      </div>
      <nav className="sidebar-nav">
        <NavItem
          label="Upload"
          active={view === "home"}
          onClick={() => onNavigate("home")}
          icon={<Home />}
        />
        <NavItem
          label="Line editor"
          active={view === "workspace"}
          onClick={() => hasDoc && onNavigate("workspace")}
          disabled={!hasDoc}
          icon={<Pencil />}
        />
        <NavItem
          label="Verify"
          active={view === "verify"}
          onClick={() => hasDoc && onNavigate("verify")}
          disabled={!hasDoc}
          icon={<Check />}
        />
        <NavItem
          label="Dashboard"
          active={view === "dashboard"}
          onClick={() => onNavigate("dashboard")}
          icon={<Grid />}
        />
      </nav>
      <div className="sidebar-footer">
        <button className="sidebar-icon-btn" title="Help">
          <Question />
        </button>
      </div>
    </aside>
  );
}

function NavItem({
  label,
  active,
  onClick,
  icon,
  disabled,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      className={`sidebar-item ${active ? "sidebar-item--active" : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={disabled ? `${label} (upload a PDF first)` : label}
    >
      {icon}
    </button>
  );
}

const STROKE = "currentColor";

function Scales() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3v18M5 21h14M7 9l-3 6h6l-3-6Zm10 0-3 6h6l-3-6Z"
        stroke={STROKE}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Home() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="m3 11 9-8 9 8M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"
        stroke={STROKE}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Pencil() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="m15 4 5 5L8 21H3v-5L15 4Z"
        stroke={STROKE}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Check() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <path
        d="M9 12l2 2 4-4M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
        stroke={STROKE}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function Grid() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
      <rect x="3" y="3" width="7" height="7" rx="1.5" stroke={STROKE} strokeWidth="1.6" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" stroke={STROKE} strokeWidth="1.6" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" stroke={STROKE} strokeWidth="1.6" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" stroke={STROKE} strokeWidth="1.6" />
    </svg>
  );
}
function Question() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke={STROKE} strokeWidth="1.6" />
      <path
        d="M9.5 9a2.5 2.5 0 1 1 4 2c-.8.6-1.5 1-1.5 2M12 17v.01"
        stroke={STROKE}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
