// The small stage next to a video (Practice, the video screen, a shared Practice link): the formation at this moment
// of the choreo video, the formation's notes, and, for someone with a spot, where they go next.
// It follows a clock it doesn't own: call update(t, playing) from the player's loop.
import { sb, esc, schema } from './client.js';
import { ic } from './icons.js';
import { createStage } from './formation-stage.js';
import { positionsAt, sceneIndexAt, nextMove, moveWords, untilWords, countLabel, clock, spotLabel } from './formation-model.js';

// The project's plan, or null when it has none yet (or Formations isn't switched on).
export async function loadPlan(projectId) {
  if (!schema.formations || !projectId) return null;
  const { data } = await sb.from('formation_plans').select(`stage, spots, scenes, version, updated_at${schema.formationMedia ? ', media' : ''}`).eq('project_id', projectId).maybeSingle();
  if (!data) return null;
  return { ...data, media: data.media || {} };
}

// Whether a plan runs on the choreo video's clock (and so can sit next to it). A plan timed to its own music can't.
export const onChoreoClock = (plan, hasChoreo) => Boolean(plan && plan.scenes?.length && hasChoreo && (plan.media?.clock || 'choreo') === 'choreo');

// host: an empty element. opts:
//   plan { stage, spots, scenes }, names { userId: name }, me (user id or null), counts { bpm, start } or null,
//   view 'audience' | 'mirror' | 'dancer', href (the Formations page, or null), labels ('all' to name every dot),
//   onTap(spot) (tap a dot), shift (seconds to add to the clock to reach the plan's time; 0 on the choreo video).
export function createMini(host, opts) {
  let { plan, names = {}, me = null, counts = null, view = 'audience', href = null, labels = null, onTap = null, shift = 0 } = opts;
  host.classList.add('fm-mini');
  host.innerHTML = `
    <div class="fm-mini-head"><span class="fm-mini-title" data-mini-title></span>${href ? `<a class="fm-mini-open" href="${esc(href)}" data-link title="Open Formations" aria-label="Open Formations">${ic('expand', 'solo')}</a>` : ''}</div>
    <div class="fm-mini-stage" data-mini-stage></div>
    <p class="fm-mini-next" data-mini-next hidden></p>
    <p class="fm-mini-memo" data-mini-memo hidden></p>`;
  const stage = createStage(host.querySelector('[data-mini-stage]'), {
    mini: true,
    labels,
    onTap: onTap ? (id) => onTap(plan.spots.find((s) => s.id === id)) : null
  });
  stage.set({ stage: plan.stage, spots: plan.spots, names, me, view });
  const title = host.querySelector('[data-mini-title]');
  const memo = host.querySelector('[data-mini-memo]');
  const nextEl = host.querySelector('[data-mini-next]');
  const mine = () => (me ? plan.spots.find((s) => s.member_id === me) : null);
  let key = '';

  function update(t, playing = false) {
    const at = t + shift;
    const pos = positionsAt(plan.scenes, plan.spots, at);
    const spot = mine();
    const move = spot ? nextMove(plan.scenes, spot.id, at) : null;
    // The arrow shows while you hold a formation and the next move is coming up (within 8 counts, or 6 s).
    const soon = move && move.leaveAt - at <= (counts?.bpm ? (60 / counts.bpm) * 8 : 6);
    stage.render(pos, { next: soon ? move : null });
    const here = sceneIndexAt(plan.scenes, at);
    const moving = spot && pos[spot.id]?.moving;
    const head = here ? `<b>Formation ${here.index}</b><span class="muted"> of ${here.count}</span>${here.scene.label ? `<span class="fm-mini-label">${esc(here.scene.label)}</span>` : ''}` : '';
    const nextText = !spot ? '' : moving ? (move ? `Moving to formation ${move.index}` : 'Moving')
      : move ? `${untilWords(at, move.leaveAt, counts) === 'now' ? 'Go now' : `Next ${untilWords(at, move.leaveAt, counts)}`}: ${moveWords(move.from, move.to)}`
        : 'You stay here to the end.';
    const k = `${head}|${here?.scene.note || ''}|${nextText}|${Boolean(soon)}`;
    if (k === key) return;
    key = k;
    title.innerHTML = head;
    memo.hidden = !here?.scene.note;
    memo.textContent = here?.scene.note || '';
    nextEl.hidden = !nextText;
    nextEl.classList.toggle('soon', Boolean(soon) || Boolean(moving));
    nextEl.innerHTML = nextText ? `${spot ? `<span class="fm-mini-you" style="--c:${esc(spot.color)}">${spot.number}</span>` : ''}${esc(nextText)}` : '';
  }

  return {
    update,
    setView(v) { view = v; stage.set({ view }); key = ''; },
    setShift(s) { shift = s; key = ''; },
    setPlan(next) { plan = next; stage.set({ stage: plan.stage, spots: plan.spots, names, me, view }); key = ''; },
    // What's on the stage right now, in words (for a note's tag).
    describe(t) { const h = sceneIndexAt(plan.scenes, t + shift); return h ? { index: h.index, label: h.scene.label || '' } : null; },
    get plan() { return plan; },
    countAt: (t) => countLabel(t, counts) || clock(t),
    spotName: (s) => spotLabel(s, names)
  };
}
