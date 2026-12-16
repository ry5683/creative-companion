"use client";

import { BulkReview } from "./BulkReview";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { parseAction } from "@/lib/commands";
import { expressionNow, feel, justKind, setCompanionExpression, wordsFeel } from "@/lib/companion/mood";
import { describe as describeFeelings, feelingsNow, noteFeeling } from "@/lib/companion/feelings";
import { companionPet, companionReact, companionSay, paradeAsk, shapeAsk } from "@/lib/companion/store";
import { closeTop, pressButton, scrollPage, typeInto } from "@/lib/pressButton";
import { DIRECT_POSTING } from "@/lib/social/directPosting";
import { SHOW_ANALYTICS } from "@/lib/showAnalytics";
import { act, answerPending, type Hands } from "@/lib/voiceAgent/run";
import { BACK, FORWARD } from "./PageMotion";
import { CompanionSay } from "./companion/CompanionSay";
import { CompanionTips } from "./companion/CompanionTips";
import { LivelyCompanion } from "./companion/LivelyCompanion";
import { VoiceBar, type VoiceSignal } from "./VoiceBar";
import { FieldMic } from "./FieldMic";
import { JobsBoard } from "./companion/JobsBoard";
import { openBoard } from "@/lib/companion/jobs";
import { TabsLeft } from "./NavTabs";
import { isPublicPage } from "@/lib/publicPages";
import { keyboardMayBeUp, watchScreenBottom } from "@/lib/screenBottom";
import { OldChrome } from "./home/OldChrome";

/**
 * One voice bar for the whole app, in the page frame, so it stays put as
 * the photographer moves between pages.
 * Each page plugs in its own commands with useVoicePage(); whatever a page
 * doesn't handle (scrolling, pressing buttons, going to another page) is
 * handled here, everywhere.
 */

export type VoicePage = {
  /** The shoot commands are about, for better transcription of its names. */
  projectId?: string;
  provider?: string | null;
  disabled?: boolean;
  placeholder?: string;
  signal?: VoiceSignal | null;
  /** True when the page handled it; false to let the app-wide commands try. */
  onCommand: (text: string) => boolean;
};

type Store = {
  get: () => VoicePage | null;
  set: (page: VoicePage | null, owner: symbol) => void;
  release: (owner: symbol) => void;
  subscribe: (fn: () => void) => () => void;
};

function createStore(): Store {
  let page: VoicePage | null = null;
  let owner: symbol | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((fn) => fn());
  const same = (a: VoicePage | null, b: VoicePage | null) =>
    !!a &&
    !!b &&
    a.projectId === b.projectId &&
    a.provider === b.provider &&
    a.disabled === b.disabled &&
    a.placeholder === b.placeholder &&
    a.signal?.key === b.signal?.key &&
    a.signal?.tone === b.signal?.tone;
  return {
    get: () => page,
    set: (next, who) => {
      const changed = owner !== who || !same(page, next);
      owner = who;
      // The handler is always the latest; only a visible change re-renders the bar.
      page = next;
      if (changed) emit();
    },
    release: (who) => {
      if (owner !== who) return;
      owner = null;
      page = null;
      emit();
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

const VoiceStore = createContext<Store | null>(null);

/** A page's commands for the shared voice bar, kept current on every render. */
/** Renders nothing: plugs a page's commands into the shared voice bar. Usable after early returns. */
export function VoiceCommands(page: VoicePage) {
  useVoicePage(page);
  return null;
}

export function useVoicePage(page: VoicePage): void {
  const store = useContext(VoiceStore);
  const owner = useRef(Symbol("voice-page"));
  useLayoutEffect(() => {
    store?.set(page, owner.current);
  });
  useLayoutEffect(() => {
    const me = owner.current;
    return () => store?.release(me);
  }, [store]);
}

/** Pages anyone can go to by voice: "go to privacy", "open teach me". */
const PAGES: [RegExp, string][] = [
  [/^home|start$/, "/"],
  [/^(?:my |all (?:my )?)?shoots$/, "/shoots#all"],
  [/^(?:to )?review$/, "/shoots#review"],
  [/^(?:my )?account|you$/, "/you"],
  [/^new shoot|create(?: a)? shoot|upload(?: photos| videos)?$/, "/new"],
  [/^approved(?: posts)?$/, "/shoots#approved"],
  [/^calendar|schedule|planned$/, "/shoots#planned"],
  ...(DIRECT_POSTING ? ([[/^replies|inbox|messages$/, "/replies"]] as [RegExp, string][]) : []),
  ...(SHOW_ANALYTICS ? ([[/^(?:monthly )?report|analytics$/, "/report"]] as [RegExp, string][]) : []),
  [/^settings|preferences|accounts$/, "/settings"],
  [/^(?:the )?(?:brand )?voice|studio|samples$/, "/learning#samples"],
  [/^(?:teach me|habits|what it(?:'s| has) learned|learning|what you(?:'ve| have) learned)$/, "/learning"],
  [/^privacy$/, "/privacy"],
];


export function VoiceProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createStore);
  return (
    <VoiceStore.Provider value={store}>
      {children}
      {/* It reads the page address, which is only known in the browser. */}
      <Suspense fallback={null}>
        {/* Not on the new Home, which has its own companion (components/home/OldChrome). */}
        <OldChrome>
          <SharedVoiceBar store={store} />
        </OldChrome>
      </Suspense>
    </VoiceStore.Provider>
  );
}

function SharedVoiceBar({ store }: { store: Store }) {
  const page = useSyncExternalStore(store.subscribe, store.get, () => null);
  const router = useRouter();
  const path = usePathname();
  const [own, setOwn] = useState<VoiceSignal | null>(null);
  const keyRef = useRef(1_000_000);
  // Arriving on a page ends its "going there" pulse.
  const [shownPath, setShownPath] = useState(path);
  if (path !== shownPath) {
    setShownPath(path);
    setOwn(null);
  }
  // Signing in, the phone post kit and a client's review link have no bar.
  const noBar = isPublicPage(path);
  const dockRef = useDockHeight(!noBar);
  const typingOnPage = useTypingOnPage();
  // Also on <html>, so floating bars outside the dock (Settings' save bar) step aside too.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-page-typing", typingOnPage);
    return () => document.documentElement.removeAttribute("data-page-typing");
  }, [typingOnPage]);
  // Keeps the bar on the glass if iOS leaves the visible area panned away (lib/screenBottom).
  useEffect(() => (noBar ? undefined : watchScreenBottom()), [noBar]);
  if (noBar) return null;

  const signal = (label: string, tone: VoiceSignal["tone"]) => {
    keyRef.current += 1;
    const key = keyRef.current;
    setOwn({ key, tone, label, onDismiss: () => setOwn((s) => (s?.key === key ? null : s)) });
    if (tone !== "working") setTimeout(() => setOwn((s) => (s?.key === key ? null : s)), tone === "miss" ? 5000 : 2600);
  };

  /** How he carries out what you ask, when it takes understanding the page (lib/voiceAgent). */
  const hands: Hands = {
    go: (to) => router.push(to, { transitionTypes: to === "/" ? BACK : FORWARD }),
    back: () => router.back(),
    scroll: scrollPage,
    signal,
    say: (line) => companionSay(line, 2600),
  };

  const onCommand = (text: string) => {
    setOwn(null);
    void (async () => {
      // He just asked "should I delete …?": this is the answer.
      if (await answerPending(text, hands)) return;
      handle(text);
    })();
  };

  const handle = (text: string) => {
    // Asking him for a shape, or to show them off.
    const noun = shapeAsk(text);
    if (noun) return companionPet({ type: "shape", noun });
    const parade = paradeAsk(text);
    if (parade) return companionPet({ type: "parade", all: parade.all });
    // Kind words light him up and harsh ones dim him (his help stays the same). A plain thanks gets a reply.
    // Asking what he did or is doing: the board opens.
    if (/^(?:hey |so )?(?:what (?:did|have) (?:you|u) (?:do|done)|what (?:are|r) (?:you|u) (?:doing|working on)|show (?:me )?(?:your|the) (?:board|jobs|tasks)|what i did)\b/i.test(text.trim())) {
      openBoard();
      return;
    }
    // Asking how he is: he says how he feels (feelings.ts + persistent expression).
    if (/^(?:hey |so )?(?:how (?:are|r) (?:you|u)(?: feeling| doing)?|how(?:'s| is) it going|are (?:you|u) (?:ok|okay|mad|angry|upset|grumpy|sad|happy|confused|curious)|what(?:'s| is) (?:wrong|up with you))\b/i.test(text.trim())) {
      companionSay(describeFeelings(feelingsNow(), expressionNow()), 3200);
      return;
    }
    const felt = wordsFeel(text);
    if (felt === "neg") {
      feel(-1, 9);
      noteFeeling("harsh");
      setCompanionExpression("sad", 18);
      companionReact("sad");
    }
    if (felt === "pos") {
      feel(1, 5);
      noteFeeling("kind");
      setCompanionExpression("happy", 18);
      if (justKind(text)) {
        companionReact("joy");
        companionSay(["Anytime.", "Happy to help.", "Hehe. You're welcome.", "That made my day."][Math.floor(Math.random() * 4)], 2000);
        return;
      }
    }
    companionPet({ type: "mention", text });
    // Going to another page comes first, so "open brand voice" isn't taken for a shoot's name.
    const said = text.trim().replace(/[.!?]+$/, "").toLowerCase();
    if (/^(?:please\s+)?(?:do\s+a\s+)?barrel\s*roll$/.test(said)) {
      companionReact("barrelroll");
      setCompanionExpression("happy", 10);
      companionSay(["Do a barrel roll!", "Wooo! Barrel roll!", "Z or R twice!"][Math.floor(Math.random() * 3)], 2200);
      return signal("Barrel roll!", "ok");
    }
    const go = /^(?:go to|open|show(?: me)?|take me to|back to)\s+(?:the |my )?(.+)$/.exec(said)?.[1] ?? said;
    const target = PAGES.find(([pattern]) => pattern.test(go))?.[1];
    if (target && go !== said) {
      signal("Going there…", "working");
      router.push(target, { transitionTypes: target === "/" ? BACK : FORWARD });
      return;
    }
    if (store.get()?.onCommand(text)) return;
    if (/^(?:go )?back$/.test(said)) {
      router.back();
      return signal("Back.", "ok");
    }
    const action = parseAction(text, "home");
    if (action?.type === "scroll") {
      scrollPage(action.to);
      return signal("Scrolled.", "ok");
    }
    if (action?.type === "close") {
      closeTop();
      return signal("Closed.", "ok");
    }
    if (action?.type === "type" && typeInto(action.text)) return signal("Typed.", "ok");
    // A button's exact name is pressed at once; anything that deletes waits for a yes (below).
    const pressed = pressButton(action?.type === "press" ? action.label : text, document, action?.type === "press" ? "fuzzy" : "whole");
    if (pressed.ok) return signal(`Pressed ${pressed.label}.`, "ok");
    // Anything else, said however you like: he works out what you mean from the page, and does it.
    void act(text, {
      ...hands,
      signal: (label, tone) => {
        if (tone === "miss") {
          setCompanionExpression("confused", 10);
          companionReact("confused");
        }
        signal(label, tone);
      },
    });
  };

  return (
    // The bar is pinned to the bottom of the window (position: fixed), never
    // left in the page's flow: in the flow, a page shorter than the window
    // (All done, an empty Review) or a phone's browser bar sliding away left
    // it floating halfway up with empty space below. The spacer keeps the
    // page's last lines scrollable out from under it.
    <>
    <div aria-hidden className="h-[var(--cc-dock-h)]" />
    {/* A named region, so screen readers list the bar with the page's other landmarks. */}
    <section aria-label="Companion bar" ref={dockRef} data-page-typing={typingOnPage ? "" : undefined} className="cc-voice-dock pointer-events-none fixed inset-x-0 z-10">
      <div className="relative px-4 pb-[max(16px,env(safe-area-inset-bottom,0px))] pt-1 max-[760px]:pt-7">
      <div data-voice-dock="" className="pointer-events-none relative mx-auto max-w-[620px] [&>*]:pointer-events-auto">
        <CompanionSay />
        <LivelyCompanion />
        <CompanionTips />
        <VoiceBar
          projectId={page?.projectId}
          provider={page?.provider ?? null}
          disabled={page?.disabled ?? false}
          placeholder={page?.placeholder ?? "Say or type a button's name, or “go to teach me”"}
          onCommand={onCommand}
          signal={own ?? page?.signal ?? null}
          left={<TabsLeft />}
        />
      </div>
      </div>
    </section>
    {/* The bar comes to whichever box you're typing in (your tab perches on it). */}
    <FieldMic />
    {/* While he works, he turns into a board you can open (lib/companion/jobs.ts). */}
    <JobsBoard />
    <BulkReview />
    </>
  );
}

/**
 * Keeps the CSS variable --cc-dock-h equal to the voice bar's height, so the
 * page can leave room for it (the spacer under the page, main's min-height,
 * the Settings save bar). It grows while a notice or error shows above the bar.
 */
function useDockHeight(shown: boolean) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!shown || !el) {
      root.style.setProperty("--cc-dock-h", "0px");
      return;
    }
    const set = () => root.style.setProperty("--cc-dock-h", `${Math.ceil(el.getBoundingClientRect().height)}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(el);
    return () => watch.disconnect();
  }, [shown]);
  return ref;
}

/**
 * True while you type into the page (not the bar itself) on a touch screen.
 * The bar then steps out of the way, as a phone app's tab bar does, instead
 * of floating over the keyboard or being nudged around by iOS as it pans to
 * the field. It comes back, in the same place, when the keyboard closes.
 */
function useTypingOnPage(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const touch = window.matchMedia("(pointer: coarse)");
    const check = () => {
      const el = document.activeElement as HTMLElement | null;
      setTyping(touch.matches && keyboardMayBeUp() && !el!.closest(".cc-voice-dock"));
    };
    // focusout fires before the next field gets focus: look once things have settled.
    const later = () => requestAnimationFrame(check);
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", later);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", later);
    };
  }, []);
  return typing;
}
