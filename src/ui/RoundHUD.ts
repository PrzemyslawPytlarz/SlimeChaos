import { localizeActionLabel, localizeCardName, localizeModeName } from '../core/contentI18n';
import { localizeInRoundText, localizeStandingsValue } from '../core/gameTextI18n';
import { t } from '../core/i18n';
import {
  formatGamepadButton,
  formatKeyCode,
  formatMoveKeysSummary,
  inputBindings,
} from '../core/InputBindings';
import { CHAOS_CATEGORY_COLORS, getSlotPalette } from '../core/types';
import { MatchManager } from '../match/MatchManager';

export class RoundHUD {
  private lastMarkupKey = '';

  constructor(private readonly match: MatchManager) {}

  public reset(): void {
    this.lastMarkupKey = '';
  }

  /**
   * High-frequency HUD update (called smoothly during ROUND_INTRO, ROUND_ACTIVE, ROUND_END).
   */
  public renderLive(container: HTMLElement): void {
    const rc = this.match.roundController;
    if (!rc) return;

    const hud = rc.ctx.hud;
    const mode = rc.mode.meta;
    const activeCards = this.match.draftManager.getActiveCards();

    const roundLabel = this.match.isSandboxMode
      ? t('hud.sandbox')
      : this.match.isSuddenDeath
        ? t('hud.suddenDeath')
        : `R${this.match.currentRoundIndex}/${this.match.totalPlannedRounds}`;

    const timerSec = Math.ceil(rc.ctx.timeRemaining);
    const timerUrgent = timerSec <= 5 && this.match.phase === 'ROUND_ACTIVE';
    const isRoundEnd = this.match.phase === 'ROUND_END';
    const outcome = this.match.lastRoundOutcome;

    let centerOverlayHtml = '';
    let topEventToastHtml = '';
    if (isRoundEnd && outcome) {
      const winnerNames = outcome.winnerIds
        .map((id) => this.match.settings.players[id]?.name ?? `P${id + 1}`)
        .join(' & ');
      centerOverlayHtml = `
        <div class="hud-center-banner" style="background:linear-gradient(135deg, #ff4757, #ffb703); top:44%; pointer-events:auto;">
          <div style="font-size:20px; letter-spacing:0.08em;">ROUND COMPLETE</div>
          <div style="font-size:42px; margin:4px 0;">${winnerNames || 'DRAW'} WINS!</div>
          <div style="font-size:16px; font-weight:800; opacity:0.95;">${outcome.reason}</div>
          <div style="display:flex; justify-content:center; gap:8px; margin-top:12px; flex-wrap:wrap;">
            ${outcome.placements
              .map((pl) => {
                const slot = this.match.settings.players[pl.playerId];
                const pal = getSlotPalette(slot, pl.playerId);
                return `<span class="mini-pill" style="background:${pal.css}; color:#fff; font-size:13px; padding:4px 10px;">
                  #${pl.rank} ${slot.name} ${pl.pointsAwarded > 0 ? `+${pl.pointsAwarded} PTS` : ''}
                </span>`;
              })
              .join('')}
          </div>
        </div>
      `;
    } else if (hud.bannerText) {
      const bannerInfo = localizeInRoundText(hud.bannerText);
      // Pre-round GET READY! / GO! shows briefly at top-upper; all live match events sit cleanly at the top!
      if (this.match.phase === 'ROUND_INTRO' || hud.bannerText === 'GO!') {
        topEventToastHtml = `
          <div class="hud-event-toast" style="background:${hud.bannerColor}; font-size:34px; padding:10px 34px;">
            ${bannerInfo.text}
          </div>
        `;
      } else {
        topEventToastHtml = `
          <div class="hud-event-toast" style="background:${hud.bannerColor};">
            ${bannerInfo.text}
          </div>
        `;
      }
    }

    // Build lightweight live standings board if scoring/HP mode
    let standingsHtml = '';
    if (hud.showStandings && hud.standings.length > 0) {
      standingsHtml = `
        <div class="hud-standings-board">
          ${hud.standings
            .map((entry, idx) => {
              const pct = Math.max(0, Math.min(100, (entry.score / Math.max(1, entry.maxScore)) * 100));
              const rankText = `#${idx + 1}`;
              return `
                <div class="standings-row" style="opacity:${entry.alive ? 1 : 0.5};">
                  <div class="standings-header">
                    <div style="display:flex; align-items:center; gap:6px; min-width:0;">
                      <span class="rank-badge" style="background:${idx === 0 ? '#FFB703' : '#E9EEFA'};">${rankText}</span>
                      <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${entry.name}</span>
                    </div>
                    <span style="color:var(--ink);">${localizeStandingsValue(entry.displayValue)}</span>
                  </div>
                  <div class="pill-bar-track">
                    <div class="pill-bar-fill" style="width:${pct.toFixed(1)}%; background:${entry.color};"></div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }

    // Conditional compact Action pill (zero excess words!)
    const localHumansForAction = this.match
      .getActiveSlots()
      .filter((s) => s.input !== 'bot' && s.input !== 'remote');
    const primaryActor = localHumansForAction[0]
      ? rc.players.find((p) => p.id === localHumansForAction[0].id)
      : undefined;
    const resolvedActionRaw =
      mode.id === 'laser_commander' && primaryActor
        ? primaryActor.role === 'pilot'
          ? 'FIRE'
          : 'BLINK'
        : hud.actionLabel;
    const localizedAction = resolvedActionRaw ? localizeActionLabel(resolvedActionRaw) : null;
    const actionPillHtml = localizedAction
      ? `<div class="hud-action-pill">
          ${localizedAction}
          ${
            hud.actionCooldownRatio > 0.02
              ? `<span style="margin-left:6px; font-size:15px; opacity:0.85;">${Math.round((1 - hud.actionCooldownRatio) * 100)}%</span>`
              : ''
          }
        </div>`
      : '';

    // Compact mode-aware controls hint for bottom-left corner (reflects live custom bindings)
    const localHumans = this.match
      .getActiveSlots()
      .filter((s) => s.input !== 'bot' && s.input !== 'remote');
    const primaryInput = localHumans[0]?.input;
    const bindings = inputBindings.getLiveRef();
    let moveKey: string;
    let jumpKey: string;
    let actionKey: string;
    if (primaryInput?.startsWith('gamepad_')) {
      moveKey = bindings.gamepad.stick === 'right' ? 'R-STICK' : 'L-STICK';
      jumpKey = formatGamepadButton(bindings.gamepad.jump);
      actionKey = formatGamepadButton(bindings.gamepad.action);
    } else if (primaryInput === 'keyboard_p2') {
      moveKey = formatMoveKeysSummary(bindings.keyboardP2);
      jumpKey = formatKeyCode(bindings.keyboardP2.jump);
      actionKey = formatKeyCode(bindings.keyboardP2.action);
    } else {
      moveKey = formatMoveKeysSummary(bindings.keyboardP1);
      jumpKey = formatKeyCode(bindings.keyboardP1.jump);
      actionKey = formatKeyCode(bindings.keyboardP1.action);
    }
    const activePlayer = localHumans[0]
      ? rc.players.find((p) => p.id === localHumans[0].id)
      : undefined;
    const controlsParts: string[] = [];
    if (localHumans.length > 0) {
      if (activePlayer?.role === 'pilot') {
        controlsParts.push(`<kbd>${moveKey}</kbd> ${t('hud.aim')}`);
      } else {
        controlsParts.push(`<kbd>${moveKey}</kbd> ${t('hud.move')}`);
        if (!activePlayer || activePlayer.stats.canJump) {
          controlsParts.push(`<kbd>${jumpKey}</kbd> ${t('hud.jump')}`);
        }
      }
      if (localizedAction) {
        controlsParts.push(`<kbd>${actionKey}</kbd> ${localizedAction}`);
      }
      controlsParts.push(`<kbd>ESC</kbd> ${t('hud.pause')}`);
    }
    const controlsHintHtml =
      controlsParts.length > 0
        ? `<div class="hud-controls-hint">${controlsParts.join('<span class="hud-ctrl-sep">·</span>')}</div>`
        : '';

    const backToCodexHtml =
      this.match.isSandboxMode && this.match.sandboxFromCodex
        ? `<button class="btn btn-sm btn-gold" style="pointer-events:auto;" data-return-codex="1">${t('hud.backToCodex')}</button>`
        : '';

    const killFeedItems = hud.killFeed ?? [];
    const killFeedHtml =
      killFeedItems.length > 0
        ? `
          <div class="hud-kill-feed">
            ${killFeedItems
              .map((item) => {
                if (item.killerName) {
                  return `
                    <div class="kill-feed-item">
                      <span class="kill-feed-dot" style="background:${item.killerColor ?? '#FFB703'};"></span>
                      <span class="kill-feed-name">${escapeHtml(item.killerName)}</span>
                      <span class="kill-feed-arrow">&rarr;</span>
                      <span class="kill-feed-dot" style="background:${item.victimColor};"></span>
                      <span class="kill-feed-name is-victim">${escapeHtml(item.victimName)}</span>
                    </div>
                  `;
                }
                return `
                  <div class="kill-feed-item">
                    <span class="kill-feed-dot" style="background:${item.victimColor};"></span>
                    <span class="kill-feed-name is-victim">${escapeHtml(item.victimName)}</span>
                    <span class="kill-feed-out">${t('hud.outTag')}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        : '';

    const html = `
      <div class="hud-layer">
        <div class="hud-top-bar">
          <div class="hud-sticker-group">
            ${backToCodexHtml}
            <div class="hud-sticker" style="background:#FFB703;">${roundLabel}</div>
            <div class="hud-sticker" style="background:${mode.accentColor}; color:#fff;">${localizeModeName(mode)}</div>
            ${hud.isTeamRound ? `<div class="hud-sticker" style="background:#00B4D8; color:#fff;">${t('hud.teamBadge')}</div>` : ''}
            ${actionPillHtml}
          </div>

          <div class="hud-cards-strip">
            ${activeCards
              .map((c) => {
                const cs = CHAOS_CATEGORY_COLORS[c.category];
                return `<span class="chaos-mini-pill" style="background:${cs.bg}; color:${cs.text};">${localizeCardName(c)}</span>`;
              })
              .join('')}
          </div>
        </div>

        <div class="hud-timer ${timerUrgent ? 'urgent' : ''}">${timerSec}</div>
        ${killFeedHtml}

        <div class="hud-top-events">
          ${(() => {
            if (!hud.modeStatusText) return '';
            const statusInfo = localizeInRoundText(hud.modeStatusText);
            const styleStr = statusInfo.textColor
              ? ` style="color:${statusInfo.textColor}; border-color:${statusInfo.accentColor ?? statusInfo.textColor};"`
              : '';
            return `<div class="hud-mode-status"${styleStr}>${statusInfo.text}</div>`;
          })()}
          ${(() => {
            if (!hud.modeProgress) return '';
            const pct = Math.max(0, Math.min(100, hud.modeProgress.ratio * 100));
            return `
              <div class="hud-mode-progress ${hud.modeProgress.urgent ? 'urgent' : ''}">
                <div class="hud-mode-progress-fill" style="width:${pct.toFixed(1)}%; background:${hud.modeProgress.color};"></div>
              </div>
            `;
          })()}
          ${topEventToastHtml}
        </div>
        ${controlsHintHtml}
        ${standingsHtml}
        ${centerOverlayHtml}
      </div>
    `;

    // Avoid unnecessary DOM thrash when nothing visually changed
    if (html === this.lastMarkupKey) return;
    this.lastMarkupKey = html;
    container.innerHTML = html;

    container.querySelector('[data-return-codex]')?.addEventListener('click', () => {
      this.match.audio.playUiClick();
      this.match.goToCodex();
    });
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
