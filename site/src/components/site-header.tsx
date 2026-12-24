import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { site } from "@/lib/site";
import { SocialIcon } from "@/components/social-icons";
import { MorphingNavBrand } from "@/components/morphing-name";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/", label: "Home" },
  { href: "/#about", label: "About" },
  { href: "/#work", label: "Work" },
  { href: "/#apps", label: "Apps" },
  { href: site.fleet.html, label: "Activity" },
  { href: site.fleet.operations, label: "Fleet Operations" },
] as const;

// Simple With Us has its own menu item, so the social lists leave it out.
const social = site.social.filter((s) => s.id !== "simplewithus");

// The whole row needs 72rem.  Narrower screens get the menu button instead.
const desktopItem =
  "inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-sm)] px-2.5 text-sm text-fg-muted transition-colors hover:bg-bg-subtle hover:text-fg";

const mobileItem =
  "flex min-h-11 items-center gap-2 px-3 text-base font-medium tracking-tight text-fg transition-colors hover:bg-bg-subtle";

type OpenMenu = "none" | "links";

export function SiteHeader({ className }: { className?: string }) {
  const [open, setOpen] = useState<OpenMenu>("none");
  const mobileMenuRef = useRef<HTMLDetailsElement>(null);
  const socialButtonRef = useRef<HTMLButtonElement>(null);
  const linksId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  const close = () => {
    if (mobileMenuRef.current) mobileMenuRef.current.open = false;
    setOpen("none");
  };

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mobileMenuRef.current?.open) {
        mobileMenuRef.current.querySelector("summary")?.focus();
      }
      // Closing removes the focused link, so hand focus back to the button.
      // Focus anywhere else on the page stays where it is.
      if (document.activeElement?.closest('[role="menu"]')) {
        socialButtonRef.current?.focus();
        socialButtonRef.current.focus();
      }
      close();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", close);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", close);
    };
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b border-border/80 bg-bg/80 backdrop-blur-md",
        className,
      )}
    >
      <div className="mx-auto flex min-h-16 max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:min-h-[4.25rem] sm:gap-4 sm:px-6 sm:py-3.5 min-[72rem]:max-w-6xl">
        <MorphingNavBrand />

        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1" ref={rootRef}>
          <nav className="hidden items-center min-[72rem]:flex" aria-label="Primary">
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={desktopItem}
              >
                {item.label}
              </a>
            ))}
            <span className="mx-1 h-5 w-px shrink-0 bg-border-strong" aria-hidden />
            <a href={site.github} rel="noopener" className={desktopItem}>
              <SocialIcon id="github" className="size-4" />
              GitHub
              <ArrowUpRight className="size-3 text-fg-subtle" aria-hidden />
            </a>
            <a href={site.catalog.root} rel="noopener" className={desktopItem}>
              Simple With Us
              <ArrowUpRight className="size-3 text-fg-subtle" aria-hidden />
            </a>
          </nav>

          {/* Native disclosure works on the first tap even before hydration. */}
          <details ref={mobileMenuRef} suppressHydrationWarning className="group relative min-[72rem]:hidden">
            <summary
              aria-label="Site menu"
              className="inline-flex size-11 cursor-pointer list-none items-center justify-center rounded-[var(--radius-sm)] text-fg-muted transition-colors hover:bg-bg-subtle hover:text-fg group-open:bg-bg-subtle group-open:text-fg [&::-webkit-details-marker]:hidden"
            >
              <Menu className="size-5 group-open:hidden" aria-hidden />
              <X className="hidden size-5 group-open:block" aria-hidden />
            </summary>
            <nav
              aria-label="Mobile navigation"
              className="absolute right-0 top-[calc(100%+0.35rem)] z-50 max-h-[calc(100dvh-6rem)] w-56 overflow-y-auto overscroll-contain rounded-[var(--radius-md)] border border-border bg-bg-elevated/95 py-1 shadow-[var(--shadow-soft)] backdrop-blur-sm"
            >
              {nav.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className={mobileItem}
                  onClick={close}
                >
                  {item.label}
                </a>
              ))}
              <div className="my-1 border-t border-border" />
              <a href={site.github} rel="noopener" className={mobileItem} onClick={close}>
                <SocialIcon id="github" />
                GitHub
                <ArrowUpRight className="size-3.5 text-fg-subtle" aria-hidden />
              </a>
              <a href={site.catalog.root} rel="noopener" className={mobileItem} onClick={close}>
                <SocialIcon id="simplewithus" />
                Simple With Us
                <ArrowUpRight className="size-3.5 text-fg-subtle" aria-hidden />
              </a>
              <div className="my-1 border-t border-border" />
              {social.map((s) => (
                <a
                  key={s.id}
                  href={s.href}
                  target={s.id === "email" ? undefined : "_blank"}
                  rel={s.id === "email" ? undefined : "noopener noreferrer"}
                  className="flex min-h-11 items-center gap-3 px-3 text-fg transition-colors hover:bg-bg-subtle"
                  onClick={close}
                >
                  <span className="inline-flex size-5 shrink-0 items-center justify-center text-fg-muted">
                    <SocialIcon id={s.id} />
                  </span>
                  <span className="text-[13px] font-medium tracking-tight">{s.label}</span>
                </a>
              ))}
            </nav>
          </details>

          <div className="relative hidden min-[72rem]:block">
            <button
              ref={socialButtonRef}
              type="button"
              className={cn(
                desktopItem,
                open === "links" && "bg-bg-subtle text-fg",
              )}
              aria-expanded={open === "links"}
              aria-controls={linksId}
              aria-haspopup="menu"
              onClick={() => setOpen((v) => (v === "links" ? "none" : "links"))}
            >
              Social
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  open === "links" && "rotate-180",
                )}
                aria-hidden
              />
            </button>

            {open === "links" ? (
              <div
                id={linksId}
                role="menu"
                aria-label="Social links"
                className="absolute right-0 top-[calc(100%+0.35rem)] z-50 max-h-[calc(100dvh-4.5rem)] w-56 overflow-y-auto overscroll-contain rounded-[var(--radius-md)] border border-border bg-bg-elevated/95 py-1 shadow-[var(--shadow-soft)] backdrop-blur-sm"
              >
                {social.map((s) => (
                  <a
                    key={s.id}
                    href={s.href}
                    role="menuitem"
                    target={s.id === "email" ? undefined : "_blank"}
                    rel={s.id === "email" ? undefined : "noopener noreferrer"}
                    className="flex min-h-11 items-center gap-3 px-3 text-sm text-fg transition-colors hover:bg-bg-subtle"
                    onClick={() => setOpen("none")}
                  >
                    <span className="inline-flex size-5 shrink-0 items-center justify-center text-fg-muted">
                      <SocialIcon id={s.id} />
                    </span>
                    <span className="font-medium tracking-tight">{s.label}</span>
                  </a>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
