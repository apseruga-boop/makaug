'use strict';

/**
 * Team hub message templates (Arthur, 5 Dec 2026).
 * Ready-made messages King can pick in the composer: morning targets, midday
 * pace check, end-of-day wrap-up, weekly results, missed-target nudge, well done.
 * Pure text: no database, no sending. The server fills in each person's live
 * numbers (calls and paid today against target, follow-ups due, the week so
 * far); King can still edit every word before pressing "Send to the desk".
 * A message to the whole team uses the team totals and never one person's numbers.
 *
 * ctx for a person: { team: false, first, has_numbers, calls, target_calls, paid, target_paid, followups, week_calls, week_paid, week_days }
 * ctx for the team:  { team: true, count, has_numbers, calls, target_calls, paid, target_paid, followups, week_calls, week_paid }
 */

const n = (v) => Math.max(0, Math.round(Number(v) || 0));
const plural = (count, one, many) => `${count} ${count === 1 ? one : (many || `${one}s`)}`;

function numbersOf(ctx = {}) {
  return {
    live: ctx.has_numbers === true,
    calls: n(ctx.calls), tc: n(ctx.target_calls),
    paid: n(ctx.paid), tp: n(ctx.target_paid),
    fu: n(ctx.followups),
    wc: n(ctx.week_calls), wp: n(ctx.week_paid), wd: n(ctx.week_days)
  };
}

const greet = (ctx) => (ctx.team ? 'team' : (ctx.first || 'there'));

function followUpLine(ctx, x) {
  if (!x.live) return 'Start with your follow-ups, then work through your list.';
  if (x.fu > 0) {
    return ctx.team
      ? `${plural(x.fu, 'follow-up')} ${x.fu === 1 ? 'is' : 'are'} due across the team. Do those first, then work through your list.`
      : `You have ${plural(x.fu, 'follow-up')} due. Do those first, then work through your list.`;
  }
  return ctx.team ? 'No follow-ups are due. Go straight to your list.' : 'You have no follow-ups due, so go straight to your list.';
}

const TEMPLATES = [
  {
    key: 'morning',
    label: '🌅 Morning targets',
    title: (ctx) => (ctx.team ? 'Today\u2019s goal' : 'Today\u2019s targets'),
    kind: 'target',
    body(ctx) {
      const x = numbersOf(ctx);
      const head = `Good morning ${greet(ctx)}.`;
      const goal = x.live && (x.tc || x.tp)
        ? (ctx.team
          ? `Today\u2019s goal for the team: ${plural(x.tc, 'call')} and ${x.tp} paid between us.`
          : `Today\u2019s targets: ${plural(x.tc, 'call')} and ${x.tp} paid.`)
        : 'Please check your targets on your desk.';
      return [head, goal, followUpLine(ctx, x), 'Record the outcome of every call before the next one. Thank you!'].join('\n');
    }
  },
  {
    key: 'midday',
    label: '⏱️ Midday pace check',
    title: () => 'Midday check',
    kind: 'note',
    body(ctx) {
      const x = numbersOf(ctx);
      const head = `Midday check, ${greet(ctx)}.`;
      if (!x.live || !x.tc) return [head, 'Please look at your numbers on your desk and keep a steady pace. Follow-ups first, then your list.'].join('\n');
      const sofar = ctx.team
        ? `So far today the team has made ${x.calls} of ${x.tc} calls and ${x.paid} of ${x.tp} paid.`
        : `So far today: ${x.calls} of ${x.tc} calls and ${x.paid} of ${x.tp} paid.`;
      const pace = x.calls >= x.tc
        ? 'The calls target is already done. Well done, keep the quality up.'
        : `${plural(x.tc - x.calls, 'call')} to go. Keep a steady pace${x.fu ? ` and do the ${plural(x.fu, 'follow-up')} that ${x.fu === 1 ? 'is' : 'are'} due` : ''}.`;
      return [head, sofar, pace].join('\n');
    }
  },
  {
    key: 'endofday',
    label: '🌙 End-of-day wrap-up',
    title: () => 'End of day',
    kind: 'note',
    body(ctx) {
      const x = numbersOf(ctx);
      const today = x.live && x.tc
        ? (ctx.team
          ? `Today the team made ${x.calls} of ${x.tc} calls and ${x.paid} of ${x.tp} paid.`
          : `Today: ${x.calls} of ${x.tc} calls and ${x.paid} of ${x.tp} paid.`)
        : 'Please check today\u2019s numbers on your desk.';
      return [
        `Before you close for the day, ${greet(ctx)}:`,
        '1. Make sure every call has its outcome recorded.',
        '2. Book the follow-ups for tomorrow.',
        today,
        'Thank you for today.'
      ].join('\n');
    }
  },
  {
    key: 'weekly',
    label: '📊 Weekly results',
    title: () => 'This week',
    kind: 'note',
    body(ctx) {
      const x = numbersOf(ctx);
      const head = ctx.team ? 'Team results this week (Monday to today):' : `Your week so far, ${greet(ctx)} (Monday to today):`;
      if (!x.live) return [head, 'Please check your numbers on your desk. Thank you for the work this week.'].join('\n');
      const lines = [`${plural(x.wc, 'call')} and ${x.wp} paid.`];
      if (!ctx.team && x.tc) lines.push(`Your daily targets are ${plural(x.tc, 'call')} and ${x.tp} paid.`);
      lines.push(ctx.team ? 'Thank you all. Let\u2019s beat it next week.' : 'Thank you. Let\u2019s beat it next week.');
      return [head, ...lines].join('\n');
    }
  },
  {
    key: 'nudge',
    label: '👋 Missed-target nudge',
    title: () => 'Let\u2019s catch up today',
    kind: 'note',
    body(ctx) {
      const x = numbersOf(ctx);
      const head = `Hi ${greet(ctx)}.`;
      const help = 'Tell King if something is stopping you.';
      if (!x.live || !x.tc) return [head, 'Please check your targets on your desk and do your follow-ups first. They are the best chance to get paid.', help].join('\n');
      const subject = ctx.team ? 'The team is' : 'You are';
      const behindCalls = Math.max(0, x.tc - x.calls);
      const behindPaid = Math.max(0, x.tp - x.paid);
      if (!behindCalls && !behindPaid) return [head, `${subject} on target today (${x.calls} of ${x.tc} calls, ${x.paid} of ${x.tp} paid). Keep it up.`].join('\n');
      const short = [];
      if (behindCalls) short.push(`${plural(behindCalls, 'call')} short of the ${x.tc}`);
      if (behindPaid) short.push(`${behindPaid} paid short of the ${x.tp}`);
      return [
        head,
        `${subject} ${short.join(' and ')} today (${x.calls} calls, ${x.paid} paid so far).`,
        `Please do your follow-ups first${x.fu ? ` (${x.fu} due)` : ''}. They are the best chance to get paid.`,
        help
      ].join('\n');
    }
  },
  {
    key: 'welldone',
    label: '🎉 Well done',
    title: (ctx) => (ctx.team ? 'Well done team' : 'Well done'),
    kind: 'note',
    body(ctx) {
      const x = numbersOf(ctx);
      const head = ctx.team ? 'Well done team!' : `Well done ${greet(ctx)}!`;
      const did = x.live && (x.calls || x.paid)
        ? (ctx.team ? `Today we made ${x.calls} calls and ${x.paid} paid.` : `Today you made ${x.calls} calls and ${x.paid} paid.`)
        : 'Great work today.';
      return [head, did, 'Keep it up.'].join('\n');
    }
  }
];

/** Every template filled for one audience. `kind` is only 'target' for one person. */
function buildTemplates(ctx = {}) {
  return TEMPLATES.map((t) => ({
    key: t.key,
    label: t.label,
    title: t.title(ctx).slice(0, 120),
    body: t.body(ctx).slice(0, 2000),
    kind: ctx.team ? 'note' : t.kind,
    live: ctx.has_numbers === true
  }));
}

module.exports = { TEMPLATES, buildTemplates };
