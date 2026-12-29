"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { SignOutIcon } from "@/components/shared/signout-icon";
import { NotificationBell } from "@/components/shared/notification-bell";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/supabase-provider";
import { supabase } from "@/lib/supabase/client";

const NAV_ICONS = {
  profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  dashboard: <><rect x="3" y="3" width="8" height="8" rx="2" /><rect x="13" y="3" width="8" height="8" rx="2" /><rect x="3" y="13" width="8" height="8" rx="2" /><rect x="13" y="13" width="8" height="8" rx="2" /></>,
  admin: <path d="M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6" />,
};

function NavIcon({ name }: { name: keyof typeof NAV_ICONS }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{NAV_ICONS[name]}</svg>;
}

export function Navigation() {
  const pathname = usePathname();
  const router = useRouter();
  const inGame = pathname.startsWith("/game/");
  const inSolo = pathname.startsWith("/solo/");
  const { user, loading } = useAuth();
  const onStage = pathname === "/" || pathname === "/explore" || (pathname === "/host" && !loading && !user);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    menuDialog.current?.showModal();
    return () => { menuButton.current?.focus(); };
  }, [menuOpen]);
  const [scrolled, setScrolled] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [needsProfile, setNeedsProfile] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!user) { setIsAdmin(false); setNeedsProfile(false); return; }
    supabase.from("profiles").select("is_admin, display_name, username").eq("id", user.id).single().then(({ data }) => {
      setIsAdmin(data?.is_admin ?? false);
      setNeedsProfile(!data?.display_name || !data?.username);
    });
  }, [user]);

  // Navigating to the same URL replaces the history state that restores
  // Explore filters on Back. Let modified clicks open a new tab as usual.
  function onExploreNavigate(event: { preventDefault(): void }) {
    if (pathname !== "/explore") return;
    event.preventDefault();
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/");
    setMenuOpen(false);
  };

  return (
    <>
      <header
        className={`nav-header${inGame || inSolo ? " nav-header--game" : ""}${onStage ? " nav-header--stage" : ""}`}
        style={{
          boxShadow: scrolled ? "0 1px 8px rgba(15,23,42,0.06)" : "none",
          borderBottomColor: scrolled ? "var(--line)" : "transparent",
        }}
      >
        <div className="nav-inner">
          <Link prefetch={false} href="/" className="nav-logo">
            <span className="logo-quiz">Quiz</span>
            <span className="logo-world">World</span>
          </Link>

          {inGame && <span className="nav-game-label">Live game · {pathname.split("/").at(-1)}</span>}
          {inSolo && <span className="nav-game-label">Solo practice</span>}
          <nav className="nav-primary" aria-label="Primary navigation">
            <Link prefetch={false} href="/join" className={`nav-item ${pathname === "/join" ? "active" : ""}`}>
              <span>Join</span>
            </Link>
            <Link prefetch={false} href="/host" className={`nav-item ${pathname === "/host" ? "active" : ""}`} aria-current={pathname === "/host" ? "page" : undefined}>
              <span>Host</span>
            </Link>
            <Link prefetch={false} href="/explore" onNavigate={onExploreNavigate} className={`nav-item ${pathname === "/explore" ? "active" : ""}`}>
              <span>Explore</span>
            </Link>
            <Link prefetch={false} href="/study" className={`nav-item ${pathname === "/study" || pathname.startsWith("/study/") ? "active" : ""}`}>
              <span>Study</span>
            </Link>
            <Link prefetch={false} href="/leaderboard" className={`nav-item ${pathname === "/leaderboard" ? "active" : ""}`}>
              <span>Ranks</span>
            </Link>
            <Link prefetch={false} href="/present" className={`nav-item ${pathname === "/present" || pathname.startsWith("/present/") ? "active" : ""}`}>
              <span>Present</span>
            </Link>
            <Link prefetch={false} href="/create/activity" className={`nav-item nav-item-create ${pathname === "/create/activity" ? "active" : ""}`}>
              <span aria-hidden="true">+</span>
              <span>Create</span>
            </Link>
          </nav>

          <div className="nav-right">
            {!loading && (
              user ? (
                <>
                  <NotificationBell />
                  <Link prefetch={false} href="/profile" className="nav-icon-btn nav-profile-btn" aria-label="Profile" data-tooltip="Profile">
                    <NavIcon name="profile" />
                    {needsProfile && <span className="nav-notification-dot" />}
                  </Link>
                  <Link prefetch={false} href="/dashboard" className="nav-icon-btn" aria-label="Dashboard" data-tooltip="Dashboard">
                    <NavIcon name="dashboard" />
                  </Link>
                  {isAdmin && (
                    <Link prefetch={false} href="/admin" className="nav-icon-btn" aria-label="Admin" data-tooltip="Admin">
                      <NavIcon name="admin" />
                    </Link>
                  )}
                  <button onClick={handleSignOut} className="nav-icon-btn" aria-label="Sign Out" data-tooltip="Sign Out" style={{ background: "none", border: "none", cursor: "pointer" }}>
                    <SignOutIcon size={18} />
                  </button>
                </>
              ) : (
                <Link prefetch={false} href="/login" className="btn nav-signin">
                  Sign In
                </Link>
              )
            )}
            <button ref={menuButton} className="hamburger" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu" aria-expanded={menuOpen} aria-controls="mobile-navigation">
              <span></span>
              <span></span>
              <span></span>
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <dialog ref={menuDialog} id="mobile-navigation" className="mobile-overlay" aria-label="Navigation" onCancel={() => setMenuOpen(false)} onClick={event => { if (event.target === event.currentTarget) setMenuOpen(false); }}>
          <div className="mobile-panel" onClick={(e) => e.stopPropagation()}>
            <div className="mobile-header">
              <Link prefetch={false} href="/" className="nav-logo" onClick={() => setMenuOpen(false)}>
                <span className="logo-quiz">Quiz</span>
                <span className="logo-world">World</span>
              </Link>
              <button className="close-btn" aria-label="Close navigation" onClick={() => setMenuOpen(false)}>✕</button>
            </div>
            <div className="mobile-links" style={{ padding: "1rem" }}>
              <Link prefetch={false} href="/join" className="mobile-link">Join with a PIN</Link>
              <Link prefetch={false} href="/host" className="mobile-link">Host a game</Link>
              <Link prefetch={false} href="/explore" onNavigate={onExploreNavigate} className="mobile-link">Explore</Link>
              <Link prefetch={false} href="/study" className="mobile-link">Study</Link>
              <Link prefetch={false} href="/leaderboard" className="mobile-link">Leaderboard</Link>
              <Link prefetch={false} href="/friends" className="mobile-link">Friends</Link>
              <Link prefetch={false} href="/classrooms" className="mobile-link">Classrooms</Link>
              <Link prefetch={false} href="/groups" className="mobile-link">Trivia Groups</Link>
              <Link prefetch={false} href="/achievements" className="mobile-link">Achievements</Link>
              <Link prefetch={false} href="/present" className="mobile-link">Present</Link>
              <Link prefetch={false} href="/create/activity" className="mobile-link">Create</Link>
              {user ? (
                <>
                  <Link prefetch={false} href="/profile" className="mobile-link">Profile{needsProfile && " (finish setup)"}</Link>
                  <Link prefetch={false} href="/dashboard" className="mobile-link">Dashboard</Link>
                  {isAdmin && <Link prefetch={false} href="/admin" className="mobile-link">Admin</Link>}
                  <button onClick={handleSignOut} className="mobile-link" style={{ width: "100%", textAlign: "left", display: "flex", alignItems: "center", gap: "0.4rem" }}><SignOutIcon size={16} /> Sign Out</button>
                </>
              ) : (
                <Link prefetch={false} href="/login" className="mobile-link">Sign In</Link>
              )}
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
