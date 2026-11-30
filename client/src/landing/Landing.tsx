import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { FoodArt } from "../ui/food/FoodArt";
import { BrandName } from "../ui/BrandName";
import avif1280 from "./hero/hallmark-1280.avif";
import jpg1280 from "./hero/hallmark-1280.jpg";
import webp1280 from "./hero/hallmark-1280.webp";
import avif1920 from "./hero/hallmark-1920.avif";
import webp1920 from "./hero/hallmark-1920.webp";
import avif768 from "./hero/hallmark-768.avif";
import webp768 from "./hero/hallmark-768.webp";

/**
 * The public landing page at "/" for anyone signed out. Signed-in students
 * land on S2 instead. Brand rules (design hand-off): cream, ink and green;
 * orange only in the logo and the notification icon.
 */
export default function Landing() {
  return (
    <div className="landing min-h-dvh bg-app text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-button focus:bg-ink focus:px-4 focus:py-2 focus:text-on-dark"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <Hero />
        <HowItWorks />
        <ForStudents />
        <ForStaff />
        <Promises />
        <Faq />
        <ClosingCta />
      </main>
      <SiteFooter />
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Building blocks
 * ------------------------------------------------------------------------- */

function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-6xl px-5 md:px-8 ${className}`}>{children}</div>;
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display font-bold ${className}`}>
      <LogoMark />
      <span>
        <BrandName />
      </span>
    </span>
  );
}

function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#1E2B26" />
      <path d="M7 15h18a9 9 0 0 1-18 0Z" fill="#FBF8F2" />
      <path d="M11 25h10" stroke="#FBF8F2" strokeWidth="2" strokeLinecap="round" />
      <circle cx="21.5" cy="9" r="2.5" fill="#D9651E" />
    </svg>
  );
}

function Eyebrow({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <p
      className={`text-caption font-semibold tracking-[0.14em] uppercase ${dark ? "text-good-tint" : "text-good"}`}
    >
      {children}
    </p>
  );
}

function SectionTitle({
  eyebrow,
  title,
  lead,
  dark = false,
  id,
}: {
  eyebrow: string;
  title: ReactNode;
  lead?: ReactNode;
  dark?: boolean;
  id: string;
}) {
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <Eyebrow dark={dark}>{eyebrow}</Eyebrow>
      <h2
        id={id}
        className="font-display text-[32px] leading-[1.1] font-bold tracking-tight md:text-[42px]"
      >
        {title}
      </h2>
      {lead && (
        <p className={`text-[17px] leading-relaxed ${dark ? "text-white/75" : "text-muted"}`}>
          {lead}
        </p>
      )}
    </div>
  );
}

const ctaBase =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-button px-6 text-body font-bold transition " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info";

/* ---------------------------------------------------------------------------
 * Header
 * ------------------------------------------------------------------------- */

const NAV = [
  ["how-it-works", "How it works"],
  ["students", "Students"],
  ["staff", "Staff"],
  ["faq", "FAQ"],
] as const;
type SectionId = (typeof NAV)[number][0];

/**
 * How far down the page the visitor is, and which section is in view. The
 * progress bar is moved directly (no re-render on every scroll event), and
 * work waits for the next frame, so scrolling stays smooth.
 */
function useScrollSpy() {
  const bar = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState<SectionId | null>(null);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      if (bar.current) bar.current.style.transform = `scaleX(${progress})`;
      setScrolled(window.scrollY > 8);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    // A section is "in view" while it crosses the middle of the screen.
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        setActive(NAV.find(([id]) => seen.get(id))?.[0] ?? null);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const [id] of NAV) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  return { bar, scrolled, active };
}

const navLink =
  "relative inline-flex h-10 items-center rounded-button px-1 text-body font-semibold transition-colors " +
  "focus-visible:outline-2 focus-visible:outline-info";

function SiteHeader() {
  const { bar, scrolled, active } = useScrollSpy();
  const [open, setOpen] = useState(false);

  // The phone menu closes with Escape, and when the screen grows past it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const wide = window.matchMedia("(min-width: 768px)");
    const onWide = () => wide.matches && setOpen(false);
    window.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  return (
    <header
      className={`sticky top-0 z-40 border-b bg-app/85 backdrop-blur-md transition-[box-shadow,border-color] duration-200 ${
        scrolled || open
          ? "border-line shadow-[0_8px_24px_-16px_rgba(30,43,38,0.35)]"
          : "border-transparent"
      }`}
    >
      <Container className="grid h-16 grid-cols-[1fr_auto] items-center gap-4 md:grid-cols-[1fr_auto_1fr]">
        <Link
          to="/"
          className="flex h-10 items-center justify-self-start rounded-button focus-visible:outline-2 focus-visible:outline-info"
          onClick={() => setOpen(false)}
        >
          <Wordmark className="text-bar leading-none" />
        </Link>

        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex items-center gap-8">
            {NAV.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={active === id ? "location" : undefined}
                  className={`${navLink} ${active === id ? "text-ink" : "text-ink/70 hover:text-ink"}`}
                >
                  {label}
                  <span
                    aria-hidden
                    className={`absolute inset-x-1 bottom-1 h-0.5 origin-left rounded-full bg-good transition-transform duration-200 ${
                      active === id ? "scale-x-100" : "scale-x-0"
                    }`}
                  />
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center justify-self-end gap-2">
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center rounded-button bg-ink px-5 text-body font-bold text-on-dark transition-colors hover:bg-ink/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info"
          >
            Log in
          </Link>
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-button border-[1.5px] border-line-strong bg-surface md:hidden focus-visible:outline-2 focus-visible:outline-info"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            <MenuIcon open={open} />
          </button>
        </div>
      </Container>

      {open && (
        <nav id="site-menu" aria-label="Main" className="border-t border-line md:hidden">
          <Container>
            <ul className="flex flex-col py-2">
              {NAV.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    aria-current={active === id ? "location" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex min-h-12 items-center justify-between rounded-button px-2 text-body font-semibold focus-visible:outline-2 focus-visible:outline-info ${
                      active === id ? "text-good" : "text-ink"
                    }`}
                  >
                    {label}
                    {active === id && <span className="text-caption">You're here</span>}
                  </a>
                </li>
              ))}
            </ul>
          </Container>
        </nav>
      )}

      {/* How far down the page: grows as you scroll. */}
      <div
        ref={bar}
        aria-hidden
        className="absolute inset-x-0 -bottom-px h-0.5 origin-left scale-x-0 bg-good"
      />
    </header>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
    </svg>
  );
}

/* ---------------------------------------------------------------------------
 * Hero
 * ------------------------------------------------------------------------- */

/**
 * Students queuing at the Hallmark counter, behind the hero. AVIF, then WebP,
 * then JPEG, each in three widths: the browser takes the lightest it can show
 * sharply. The photo is a wide strip. On phones and tablets it fills the hero,
 * cropped to the queue. On large screens it would have to be blown up to fill
 * the hero's height, so instead the whole strip sits sharp along the bottom,
 * and a blurred copy fills the space behind it.
 */
function HallmarkPhoto({ sizes, className }: { sizes: string; className: string }) {
  return (
    <picture>
      <source
        type="image/avif"
        srcSet={`${avif768} 768w, ${avif1280} 1280w, ${avif1920} 1920w`}
        sizes={sizes}
      />
      <source
        type="image/webp"
        srcSet={`${webp768} 768w, ${webp1280} 1280w, ${webp1920} 1920w`}
        sizes={sizes}
      />
      <img
        src={jpg1280}
        alt=""
        width={1920}
        height={600}
        fetchPriority="high"
        decoding="async"
        className={`hero-photo ${className}`}
      />
    </picture>
  );
}

function Hero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate overflow-hidden bg-ink text-on-dark"
    >
      <HallmarkPhoto
        sizes="(min-width: 1024px) 768px, (max-aspect-ratio: 4/3) 1920px, 100vw"
        className="absolute inset-0 size-full object-cover object-[22%_50%] md:object-[40%_50%] lg:scale-110 lg:blur-2xl"
      />
      <div aria-hidden className="absolute inset-x-0 bottom-0 hidden lg:block">
        <HallmarkPhoto
          sizes="100vw"
          className="block h-auto w-full [mask-image:linear-gradient(to_bottom,transparent,black_30%)]"
        />
      </div>
      {/* Ink over the photo: deepest behind the words, lighter where the phone floats. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-[linear-gradient(180deg,rgba(30,43,38,0.88)_0%,rgba(30,43,38,0.72)_55%,rgba(30,43,38,0.55)_100%)] md:bg-[linear-gradient(90deg,rgba(30,43,38,0.92)_0%,rgba(30,43,38,0.78)_42%,rgba(30,43,38,0.35)_100%)] lg:bg-[linear-gradient(90deg,rgba(30,43,38,0.9)_0%,rgba(30,43,38,0.6)_45%,rgba(30,43,38,0.2)_100%)]"
      />
      {/* The photo melts into the cream page below. */}
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-app"
      />
      <Container className="relative grid min-h-[calc(100svh-4rem)] items-center gap-14 pt-14 pb-28 md:min-h-[640px] md:grid-cols-[1.05fr_1fr] md:pt-20 md:pb-32 lg:min-h-[720px]">
        <div className="flex flex-col gap-6">
          <span className="hero-in inline-flex w-fit items-center gap-2 rounded-chip border border-white/25 bg-white/10 px-3 py-1.5 text-caption font-semibold text-white backdrop-blur-md">
            <span className="relative flex size-2" aria-hidden>
              <span className="absolute inset-0 rounded-full bg-[#7FD39B] motion-safe:animate-ping" />
              <span className="relative size-2 rounded-full bg-[#7FD39B]" />
            </span>
            Hallmark Cafeteria · Ashesi University
          </span>
          <h1
            id="hero-title"
            className="hero-in font-display text-[44px] leading-[1.02] font-bold tracking-tight text-balance drop-shadow-[0_2px_16px_rgba(0,0,0,0.35)] md:text-[64px]"
          >
            Lunch at Hallmark, <span className="text-[#9BE0B1]">without the line.</span>
          </h1>
          <p className="hero-in max-w-xl text-[18px] leading-relaxed text-white/85">
            Order from your phone, get a 5-digit PIN, and pay with your Meal Plan at the counter.
            Keep studying. We tell you when it's your turn.
          </p>
          <div className="hero-in flex flex-wrap gap-3">
            <Link to="/login" className={`${ctaBase} bg-app text-ink hover:bg-white`}>
              Log in to order <Arrow />
            </Link>
            <a
              href="#how-it-works"
              className={`${ctaBase} border-[1.5px] border-white/40 bg-white/10 text-white backdrop-blur-md hover:bg-white/20`}
            >
              See how it works
            </a>
          </div>
          <ul className="hero-in flex w-fit flex-wrap gap-x-6 gap-y-2 rounded-card border border-white/15 bg-white/10 px-4 py-3 text-caption font-semibold text-white/90 backdrop-blur-md">
            {["Charged to your Meal Plan", "Nothing to install", "Food held for you"].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="size-4 text-[#9BE0B1]" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="hero-phone text-ink md:-rotate-2 md:transition-transform md:duration-500 md:hover:rotate-0">
          <PhoneMockup />
        </div>
      </Container>
    </section>
  );
}

/** An illustration of S5 on a phone, built from the app's own styles. */
function PhoneMockup() {
  return (
    <div className="relative mx-auto w-full max-w-[340px]" aria-hidden>
      <div className="rounded-[44px] bg-ink p-3 shadow-[0_50px_100px_-30px_rgba(0,0,0,0.7)] ring-1 ring-white/20">
        <div className="flex flex-col gap-3 overflow-hidden rounded-[34px] bg-app px-4 pt-4 pb-6">
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span>12:50 PM</span>
            <span className="h-5 w-20 rounded-full bg-ink" />
            <span>4G</span>
          </div>
          <div className="flex items-center justify-between">
            <p className="font-display text-[18px] font-bold">Order confirmed</p>
            <span className="rounded-chip bg-good-tint px-2 py-0.5 text-[11px] font-semibold text-good">
              Food held ✓
            </span>
          </div>
          <div className="flex flex-col items-center rounded-card border-[1.5px] border-line bg-surface py-5">
            <p className="text-[11px] text-muted">Your order PIN</p>
            <p className="font-display text-[46px] leading-tight font-bold">482 19</p>
          </div>
          <div className="flex flex-col gap-1.5 rounded-card border-[1.5px] border-line bg-surface p-3 text-[13px]">
            {(
              [
                ["jollof", "Jollof rice"],
                ["chicken", "Chicken thigh"],
              ] as const
            ).map(([id, name]) => (
              <div key={id} className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="size-7 overflow-hidden rounded-[8px] bg-plate">
                    <FoodArt id={id} name={name} category="main" className="size-full" />
                  </span>
                  {name}
                </span>
                <span>×1</span>
              </div>
            ))}
            <div className="flex justify-between font-bold">
              <span>At the counter</span>
              <span>GH₵ 30.00</span>
            </div>
          </div>
          <div className="flex items-center justify-between rounded-card border-[1.5px] border-line bg-surface p-3">
            <div>
              <p className="text-[11px] text-muted">People ahead of you</p>
              <p className="font-display text-[28px] leading-none font-bold text-info">4</p>
            </div>
            <p className="text-[13px] font-semibold">About 2 min</p>
          </div>
          <div className="mt-2 rounded-button bg-ink py-2.5 text-center text-[13px] font-bold text-on-dark">
            View my order
          </div>
        </div>
      </div>

      {/* The "come now" alert. */}
      <div className="absolute -bottom-8 -left-4 w-[288px] rounded-2xl border border-line bg-surface/95 p-3 shadow-[0_20px_40px_-18px_rgba(30,43,38,0.45)] backdrop-blur hero-alert md:-left-20">
        <div className="flex items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-brand text-white">
            <Bell className="size-5" />
          </span>
          <div className="min-w-0">
            <p className="flex justify-between text-[11px] text-muted">
              <span className="font-semibold text-ink">HungerBytes</span>
              <span>now</span>
            </p>
            <p className="text-[13px] leading-snug font-semibold">3 people left. Come now.</p>
            <p className="text-[12px] leading-snug text-muted">
              Held until 1:15 PM · PIN <span className="whitespace-nowrap">482 19</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * How it works
 * ------------------------------------------------------------------------- */

const STEPS = [
  {
    title: "Order on your phone",
    body: "See today's menu with what's really left. Add only what your Meal Plan balance covers.",
    icon: <Phone className="size-6" />,
  },
  {
    title: "Get your PIN",
    body: "Confirm and your food is held for you. You get a 5-digit PIN and your place in the queue.",
    icon: <Ticket className="size-6" />,
  },
  {
    title: "Come when called",
    body: "When 3 people are left, we alert you. Show your PIN, the counter charges your Meal Plan, you collect.",
    icon: <Bell className="size-6" />,
  },
];

function HowItWorks() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-title"
      className="scroll-mt-24 border-y border-line bg-surface py-20 md:py-28"
    >
      <Container className="flex flex-col gap-12">
        <SectionTitle
          id="how-title"
          eyebrow="How it works"
          title="Three steps. No queue to stand in."
          lead="The counter stays exactly as it is today: same desk, same printer, same coupon. Only the waiting moves to your phone."
        />
        <ol className="grid gap-5 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li
              key={s.title}
              className="relative flex flex-col gap-4 rounded-[20px] border-[1.5px] border-line bg-app p-7"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-12 place-items-center rounded-[14px] bg-ink text-on-dark">
                  {s.icon}
                </span>
                <span
                  className="font-display text-[44px] leading-none font-bold text-line-strong"
                  aria-hidden="true"
                >
                  0{i + 1}
                </span>
              </div>
              <h3 className="font-display text-[22px] font-bold">{s.title}</h3>
              <p className="leading-relaxed text-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </Container>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * For students
 * ------------------------------------------------------------------------- */

const STUDENT_FEATURES = [
  {
    title: "Your balance, always in view",
    body: "Every screen shows what you'll have left. Dishes you can't afford say so before you try.",
    icon: <Wallet className="size-5" />,
  },
  {
    title: "Live portions",
    body: "When the kitchen runs out, the menu changes on your phone within a second.",
    icon: <Pulse className="size-5" />,
  },
  {
    title: "A queue you don't stand in",
    body: "Watch the people ahead of you count down from the library, the lab or your room.",
    icon: <Users className="size-5" />,
  },
  {
    title: "Change your mind",
    body: "Swap a dish or cancel until you've paid. Your PIN and your place stay the same.",
    icon: <Swap className="size-5" />,
  },
  {
    title: "Food held for you",
    body: "Your portions are set aside the moment you confirm, so nobody takes the last chicken.",
    icon: <Shield className="size-5" />,
  },
  {
    title: "Pay the way you do now",
    body: "Charged to your Meal Plan at the counter. Nothing is taken online, nothing in advance.",
    icon: <Card className="size-5" />,
  },
];

function ForStudents() {
  return (
    <section id="students" aria-labelledby="students-title" className="scroll-mt-24 py-20 md:py-28">
      <Container className="flex flex-col gap-12">
        <SectionTitle
          id="students-title"
          eyebrow="For Meal Plan students"
          title={
            <>
              Built for the 1:00 PM rush, <br className="hidden md:block" />
              not the brochure.
            </>
          }
          lead="Every screen was tested against what goes wrong at lunch today: guessing your balance, food running out mid-queue, and wrong orders at collection."
        />
        <ul className="grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {STUDENT_FEATURES.map((f) => (
            <li key={f.title} className="flex flex-col gap-3">
              <span className="grid size-10 place-items-center rounded-[12px] bg-good-tint text-good">
                {f.icon}
              </span>
              <h3 className="text-[17px] font-bold">{f.title}</h3>
              <p className="leading-relaxed text-muted">{f.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * For staff
 * ------------------------------------------------------------------------- */

function ForStaff() {
  return (
    <section
      id="staff"
      aria-labelledby="staff-title"
      className="scroll-mt-24 bg-ink py-20 text-on-dark md:py-28"
    >
      <Container className="flex flex-col gap-12">
        <SectionTitle
          id="staff-title"
          dark
          eyebrow="For Hallmark staff"
          title="Faster at the counter. Calmer in the kitchen."
          lead="Three screens, one live system. Staff sign in with the same page and land on their own tools."
        />
        <div className="grid gap-5 lg:grid-cols-3">
          <StaffCard
            title="Counter"
            body="Type the PIN, check the name, press Enter. The Meal Plan is charged once and the coupon prints."
            demo={
              <div className="flex flex-col gap-3">
                <div className="flex gap-1.5">
                  {["4", "8", "2", "1", "9"].map((d, i) => (
                    <Key key={i}>{d}</Key>
                  ))}
                  <Key wide>↵</Key>
                </div>
                <p className="text-caption text-white/70">
                  Keyboard only · F3 find by name · F5 reprint
                </p>
              </div>
            }
          />
          <StaffCard
            title="Kitchen"
            body="See portions left for every dish. Add a pan, fix a count, or mark sold out, and every phone updates."
            demo={
              <div className="flex items-center justify-between rounded-[12px] bg-white/8 px-3 py-2.5">
                <span className="font-semibold">Chicken thigh</span>
                <span className="flex items-center gap-2">
                  <span className="rounded-chip bg-warn-tint px-2 py-0.5 text-caption font-semibold text-warn">
                    Low
                  </span>
                  <span className="font-semibold text-[#9DBBF0]">3 left</span>
                  <span className="rounded-[10px] bg-good px-2.5 py-1 text-caption font-bold">
                    +20
                  </span>
                </span>
              </div>
            }
          />
          <StaffCard
            title="Admin"
            body="Tune when the queue starts and when students are called, then export the timing log to measure the counter."
            demo={
              <div className="flex flex-col gap-2 text-caption">
                {[
                  ["Start the queue when the wait is over", "5 min"],
                  ['Send "come now" at', "3 left"],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-center justify-between rounded-[10px] bg-white/8 px-3 py-2"
                  >
                    <span className="text-white/80">{k}</span>
                    <span className="font-bold">{v}</span>
                  </div>
                ))}
              </div>
            }
          />
        </div>
      </Container>
    </section>
  );
}

function StaffCard({ title, body, demo }: { title: string; body: string; demo: ReactNode }) {
  return (
    <article className="flex flex-col gap-5 rounded-[20px] border border-white/12 bg-white/[0.04] p-7">
      <div className="min-h-[92px]">{demo}</div>
      <div className="flex flex-col gap-2">
        <h3 className="font-display text-[22px] font-bold">{title}</h3>
        <p className="leading-relaxed text-white/75">{body}</p>
      </div>
    </article>
  );
}

function Key({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <span
      className={`grid h-11 place-items-center rounded-[10px] border border-white/20 bg-white/10 font-display text-[20px] font-bold shadow-[inset_0_-2px_0_rgba(0,0,0,0.35)] ${wide ? "w-14" : "w-10"}`}
    >
      {children}
    </span>
  );
}

/* ---------------------------------------------------------------------------
 * Promises
 * ------------------------------------------------------------------------- */

const PROMISES = [
  {
    title: "Never charged twice",
    body: "Each order can be charged once, by design. Pressing Enter twice changes nothing.",
  },
  {
    title: "Nothing charged for no-shows",
    body: "Unpaid food is released after 45 minutes, or 15 minutes after your alert, and you pay nothing.",
  },
  {
    title: "Your place is yours",
    body: "Editing your order keeps your ticket. Arriving early or late, the counter serves you by PIN.",
  },
];

function Promises() {
  return (
    <section aria-labelledby="promises-title" className="py-20 md:py-28">
      <Container className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <SectionTitle
          id="promises-title"
          eyebrow="Fair by design"
          title="Rules you can count on at the busiest hour."
          lead="The same rules run for every order, one at a time, so two students can never get the last portion or the same PIN."
        />
        <ul className="flex flex-col divide-y divide-line rounded-[20px] border-[1.5px] border-line bg-surface">
          {PROMISES.map((p) => (
            <li key={p.title} className="flex gap-4 p-6">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-good text-on-dark">
                <Check className="size-4" />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="text-[17px] font-bold">{p.title}</h3>
                <p className="leading-relaxed text-muted">{p.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * FAQ
 * ------------------------------------------------------------------------- */

const FAQ = [
  {
    q: "Do I pay in the app?",
    a: "No. Nothing is charged online. The cashier charges your Meal Plan when you show your PIN at the counter, exactly like today.",
  },
  {
    q: "What if I can't make it?",
    a: "Cancel from your order screen and your food goes back on the menu. If you don't come, your order is released automatically and nothing is charged.",
  },
  {
    q: "Can I change my order?",
    a: "Yes, until it's paid. Add or remove dishes and keep the same PIN and place in the queue.",
  },
  {
    q: "How do I know when to come?",
    a: "Your phone shows how many people are ahead of you, live. When 3 are left, you get a “come now” alert with how long your food is held.",
  },
  {
    q: "I'm not on the Meal Plan. Can I still eat?",
    a: "Of course. Walk up to the counter as usual and pay by cash or mobile money. You're served from the same food.",
  },
  {
    q: "Who can log in?",
    a: "Meal Plan students with their student ID, and Hallmark staff with the account the cafeteria gives them. Everyone uses the same login page.",
  },
];

function Faq() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-title"
      className="scroll-mt-24 border-t border-line bg-surface py-20 md:py-28"
    >
      <Container className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20">
        <SectionTitle
          id="faq-title"
          eyebrow="Questions"
          title="Good to know."
          lead="Anything else, ask at the Hallmark counter."
        />
        <div className="flex flex-col divide-y divide-line border-y border-line">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded text-[17px] font-bold focus-visible:outline-2 focus-visible:outline-info [&::-webkit-details-marker]:hidden">
                {f.q}
                <span className="grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] border-line text-ink transition group-open:rotate-45">
                  <Plus className="size-4" />
                </span>
              </summary>
              <p className="pt-3 pr-12 leading-relaxed text-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}

/* ---------------------------------------------------------------------------
 * Closing call to action and footer
 * ------------------------------------------------------------------------- */

function ClosingCta() {
  return (
    <section aria-labelledby="cta-title" className="py-20 md:py-24">
      <Container>
        <div className="relative overflow-hidden rounded-[28px] bg-good px-8 py-14 text-on-dark md:px-16 md:py-20">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -bottom-32 size-[420px] rounded-full bg-white/10"
          />
          <div className="relative flex flex-col items-start gap-6 md:flex-row md:items-center md:justify-between">
            <div className="flex max-w-xl flex-col gap-3">
              <h2
                id="cta-title"
                className="font-display text-[34px] leading-[1.08] font-bold tracking-tight md:text-[46px]"
              >
                Today's menu is waiting.
              </h2>
              <p className="text-[17px] text-white/85">
                Log in with your student ID. Meal Plan is linked.
              </p>
            </div>
            <Link
              to="/login"
              className={`${ctaBase} bg-surface px-7 text-ink hover:bg-app focus-visible:outline-white`}
            >
              Log in to order <Arrow />
            </Link>
          </div>
        </div>
      </Container>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="border-t border-line py-10">
      <Container className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2">
          <Wordmark className="text-bar" />
          <p className="text-caption text-muted">
            Order online, get a PIN, pay at the counter. For Hallmark Cafeteria.
          </p>
        </div>
        <div className="flex flex-col gap-1 text-caption text-muted md:items-end">
          {/* <p>CS 314 Human-Computer Interaction · Ashesi University</p> */}
          <p>© 2026 HungerBytes. All rights reserved.</p>
        </div>
      </Container>
    </footer>
  );
}

/* ---------------------------------------------------------------------------
 * Icons (24 px grid, drawn with the current text colour)
 * ------------------------------------------------------------------------- */

function Icon({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      {children}
    </svg>
  );
}

function Arrow() {
  return (
    <Icon className="size-4">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Icon>
  );
}
function Check({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Icon>
  );
}
function Plus({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}
function Phone({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="6" y="2.5" width="12" height="19" rx="3" />
      <path d="M10.5 18.5h3" />
    </Icon>
  );
}
function Ticket({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M3 8a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v8a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2Z" />
      <path d="M9 10h6M9 14h4" />
    </Icon>
  );
}
function Bell({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </Icon>
  );
}
function Wallet({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10h18M16 14.5h2" />
    </Icon>
  );
}
function Pulse({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
    </Icon>
  );
}
function Users({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5a6.5 6.5 0 0 1 3 5.5" />
    </Icon>
  );
}
function Swap({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" />
    </Icon>
  );
}
function Shield({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </Icon>
  );
}
function Card({ className }: { className?: string }) {
  return (
    <Icon className={className}>
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="M3 9.5h18M7 15h3" />
    </Icon>
  );
}
