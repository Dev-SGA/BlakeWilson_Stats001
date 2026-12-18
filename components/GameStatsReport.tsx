"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AthleteProfileCard } from "@/components/AthleteProfileCard";
import { ExportPdfButton } from "@/components/ExportPdfButton";
import { VideoLinksProvider } from "@/components/VideoLinksContext";
import { SgaBrand } from "@/components/SgaBrand";
import { SgaCornerBrand } from "@/components/SgaCornerBrand";
import {
  BackBoard,
  DefensiveBoard,
  FacingBoard,
  StatsHeroSideboard,
} from "@/components/ChicagoExploreViews";
import { HeatmapBoard } from "@/components/HeatmapBoard";
import { TopicsBoard, type Topic } from "@/components/TopicsBoard";
import { ProgressView } from "@/components/ProgressView";
import { BRAND } from "@/lib/brand";
import {
  matchSummary,
  perGameMatch,
  projectedMatch,
  seasonMatch,
  toGameStats,
  type GameStats,
  type MatchStats,
  type StatsReport,
} from "@/lib/stats";

type GameStatsReportProps = {
  report: StatsReport;
};

type SeasonMode = "total" | "perGame";

function SeasonModeToggle({ mode, onChange }: { mode: SeasonMode; onChange: (mode: SeasonMode) => void }) {
  const items: { id: SeasonMode; label: string }[] = [
    { id: "total", label: "Total" },
    { id: "perGame", label: "Per game" },
  ];

  return (
    <div className="match-nav__pills season-mode" role="group" aria-label="Season numbers">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`match-nav__pill${item.id === mode ? " is-active" : ""}`}
          aria-pressed={item.id === mode}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

function MatchSwitcher({
  matches,
  activeId,
  onChange,
}: {
  matches: MatchStats[];
  activeId: string;
  onChange: (id: string) => void;
}) {
  const pillsRef = useRef<HTMLDivElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  useEffect(() => {
    const el = pillsRef.current;
    if (!el) return;
    const update = () => {
      setCanScrollBack(el.scrollLeft > 1);
      setCanScrollForward(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [matches.length]);

  useEffect(() => {
    const el = pillsRef.current;
    const active = el?.querySelector<HTMLElement>(".match-nav__pill.is-active");
    if (!el || !active) return;
    const box = el.getBoundingClientRect();
    const pill = active.getBoundingClientRect();
    if (pill.left < box.left + 24) el.scrollBy({ left: pill.left - box.left - 24 });
    else if (pill.right > box.right - 24) el.scrollBy({ left: pill.right - box.right + 24 });
  }, [activeId]);

  const scrollBy = (direction: number) => {
    const el = pillsRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: "smooth" });
  };
  const groups = matches.reduce<{ event?: string; items: MatchStats[] }[]>((acc, match) => {
    const last = acc[acc.length - 1];
    if (last && match.event && last.event === match.event) last.items.push(match);
    else acc.push({ event: match.event, items: [match] });
    return acc;
  }, []);
  const renderPill = (match: MatchStats) => (
    <button
      key={match.id}
      type="button"
      className={`match-nav__pill${match.id === activeId ? " is-active" : ""}`}
      aria-pressed={match.id === activeId}
      onClick={() => onChange(match.id)}
    >
      {match.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={match.logo} alt="" className="club-logo club-logo--pill" />
      ) : null}
      {match.shortLabel}
    </button>
  );

  return (
    <div className="match-nav">
      <div className="match-nav__session" role="group" aria-label="Matches">
        <button
          type="button"
          className="match-nav__arrow"
          onClick={() => scrollBy(-1)}
          disabled={!canScrollBack}
          aria-label="Scroll matches back"
        >
          <span aria-hidden="true">‹</span>
        </button>
        <div
          className={`match-nav__pills${canScrollBack ? " can-back" : ""}${canScrollForward ? " can-forward" : ""}`}
          ref={pillsRef}
        >
          {groups.map((group) =>
            group.event ? (
              <span
                key={group.items[0].id}
                className="match-nav__event"
                role="group"
                aria-label={`${group.event} matches`}
              >
                <span className="match-nav__event-tag">{group.event}</span>
                {group.items.map(renderPill)}
              </span>
            ) : (
              group.items.map(renderPill)
            ),
          )}
        </div>
        <button
          type="button"
          className="match-nav__arrow"
          onClick={() => scrollBy(1)}
          disabled={!canScrollForward}
          aria-label="Scroll matches forward"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  );
}

function buildTopics(match: MatchStats): Topic[] {
  const { games, videos } = match;
  const summary = matchSummary(match);

  return [
    {
      id: "stats",
      title: "Stats",
      phase: "stats",
      content: (
        <div className="stats-stack">
          <StatsHeroSideboard summary={summary} games={games} videos={videos} />
          {match.heatmap.firstHalf.length + match.heatmap.secondHalf.length > 0 ? (
            <section className="stats-topic">
              <h3 className="stats-topic__title">Heatmap</h3>
              <HeatmapBoard heatmap={match.heatmap} />
            </section>
          ) : null}
        </div>
      ),
    },
    {
      id: "facing-1v1",
      title: "Facing 1v1",
      phase: "offensive",
      content: (
        <FacingBoard
          facing={match.facing1v1}
          games={games}
          videos={videos}
        />
      ),
    },
    {
      id: "back-1v1",
      title: "Back 1v1",
      phase: "offensive",
      content: <BackBoard back={match.back1v1} games={games} videos={videos} />,
    },
    {
      id: "defensive-1v1",
      title: "Defensive 1v1",
      phase: "defensive",
      content: <DefensiveBoard defensive={match.defensive1v1} games={games} videos={videos} />,
    },
  ];
}

export function GameStatsReport({ report }: GameStatsReportProps) {
  const { player, meta, matches } = report;
  const [tab, setTab] = useState<"match" | "season" | "fest" | "progress">("match");
  const [seasonMode, setSeasonMode] = useState<SeasonMode>("total");
  const season = useMemo(() => {
    const base = seasonMatch(matches);
    return seasonMode === "perGame" ? perGameMatch(base) : { ...base, games: undefined };
  }, [matches, seasonMode]);
  const festMatches = useMemo(() => matches.filter((item) => item.event === "Fest"), [matches]);
  const fest = useMemo(() => {
    if (festMatches.length === 0) return null;
    return { ...seasonMatch(festMatches), id: "fest", label: "Fest", shortLabel: "Fest", games: undefined };
  }, [festMatches]);
  const initialMatchId = matches.find((match) => match.kind === "session")?.id ?? matches[0]?.id ?? "";
  const [matchId, setMatchId] = useState(initialMatchId);
  const match = matches.find((item) => item.id === matchId) ?? matches[0];
  const [projected, setProjected] = useState(false);
  useEffect(() => setProjected(false), [match.id]);
  const displayMatch = match.minutes && projected ? projectedMatch(match) : match;
  const activeStats = tab === "season" ? season : tab === "fest" && fest ? fest : displayMatch;
  const exportStats: GameStats = useMemo(() => toGameStats(report, activeStats), [report, activeStats]);
  const topics = useMemo(() => buildTopics(activeStats), [activeStats]);

  return (
    <VideoLinksProvider
      initialOffensive1v1VideoLink={activeStats.offensive1v1.videoLink}
      initialDefensive1v1VideoLink={activeStats.defensive1v1.videoLink}
      initialFacing1v1VideoLink={activeStats.facing1v1.videoLink}
      initialBack1v1VideoLink={activeStats.back1v1.videoLink}
    >
      <SgaCornerBrand />

      <div className="shell">
        <header className="report-header">
          <SgaBrand />
          <div className="report-header__intro">
            <p className="report-header__eyebrow">{BRAND.legal}</p>
            <h1 className="report-header__title">{meta.title}</h1>
            <p className="report-header__meta">
              {tab === "progress" ? null : activeStats.logo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={activeStats.logo} alt="" className="club-logo club-logo--meta" />
              ) : null}
              {tab === "progress" ? "Progress across matches" : tab === "season" ? "Season totals" : tab === "fest" ? `Fest · ${festMatches.length} matches` : match.label}
            </p>
          </div>
        </header>

        <div className="report-grid">
          <AthleteProfileCard name={player.name} club={player.club} clubLogo={player.clubLogo} photoSrc={player.photo}>
            <ExportPdfButton stats={exportStats} />
          </AthleteProfileCard>

          <main className="report-main">
            <div className="view-panel">
              <div className="match-nav__pills view-tabs" role="tablist" aria-label="Report view">
                {(
                  [
                    { id: "match", label: "Match" },
                    { id: "season", label: "Season" },
                    { id: "fest", label: "Fest" },
                    { id: "progress", label: "Progress" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    className={`match-nav__pill${tab === item.id ? " is-active" : ""}${item.id === "fest" ? " match-nav__pill--fest" : ""}`}
                    onClick={() => setTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {tab === "progress" ? (
                <ProgressView matches={matches} />
              ) : tab === "fest" && fest ? (
                <>
                  <div className="fest-banner">
                    <span className="fest-banner__label">
                      Fest · {festMatches.length} matches combined
                      {festMatches.every((item) => item.minutes != null)
                        ? ` · ${festMatches.reduce((sum, item) => sum + (item.minutes ?? 0), 0)}' played`
                        : ""}
                    </span>
                    <span className="fest-banner__logos">
                      {festMatches.map((item) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <span key={item.id} className="fest-banner__team">
                          {item.logo ? <img src={item.logo} alt="" className="club-logo" /> : null}
                          {item.shortLabel}
                          {item.minutes ? <span className="fest-banner__minutes">{item.minutes}'</span> : null}
                        </span>
                      ))}
                    </span>
                  </div>
                  <TopicsBoard topics={topics} minutes={undefined} projected={false} onProjectedChange={setProjected} heading="Fest breakdown" />
                </>
              ) : tab === "season" ? (
                <>
                  <div className="match-nav match-nav--season">
                    <SeasonModeToggle mode={seasonMode} onChange={setSeasonMode} />
                  </div>
                  <TopicsBoard topics={topics} minutes={undefined} projected={false} onProjectedChange={setProjected} heading="Season breakdown" />
                </>
              ) : (
                <>
                  <MatchSwitcher matches={matches} activeId={match.id} onChange={setMatchId} />
                  <TopicsBoard
                    topics={topics}
                    minutes={match.minutes}
                    projected={projected}
                    onProjectedChange={setProjected}
                  />
                </>
              )}
            </div>
          </main>
        </div>

        <footer className="footer">
          <p className="footer__slogan">{BRAND.slogan}</p>
          <p className="footer__rights">All rights reserved.</p>
        </footer>
      </div>
    </VideoLinksProvider>
  );
}
