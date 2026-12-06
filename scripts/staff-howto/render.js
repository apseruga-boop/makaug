'use strict';
/**
 * Voice and finishing for the staff how-to videos.
 *   node scripts/staff-howto/render.js tts <id>     voice clips (piper, free and offline) -> voice.json
 *   node scripts/staff-howto/render.js final <id>   raw.webm + voice + captions -> media/staff-howto/<id>.mp4 and .jpg
 * Needs ffmpeg/ffprobe and piper (PIPER_BIN, PIPER_VOICE: en_US-lessac-medium.onnx).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const VIDEOS = require('./videos');

const BUILD = process.env.HOWTO_BUILD || '/tmp/howto/build';
const PIPER = process.env.PIPER_BIN || '/tmp/howto/venv/bin/piper';
const VOICE = process.env.PIPER_VOICE || '/tmp/howto/voices/en_US-lessac-medium.onnx';
const FONT = process.env.HOWTO_FONT || '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const OUT = path.join(__dirname, '..', '..', 'media', 'staff-howto');
const W = 1280; const VIDEO_H = 720; const BAND = 104;

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1 << 26, ...opts });
const seconds = (file) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

function wrap(text, max = 62) {
  const words = String(text).split(/\s+/); const lines = ['']; 
  for (const w of words) { const cur = lines[lines.length - 1]; if ((cur + ' ' + w).trim().length > max && cur) lines.push(w); else lines[lines.length - 1] = (cur + ' ' + w).trim(); }
  return lines.slice(0, 2).join('\n');
}

function tts(v) {
  const dir = path.join(BUILD, v.id); fs.mkdirSync(dir, { recursive: true });
  const durs = v.steps.map((s, i) => {
    const wav = path.join(dir, `say-${i + 1}.wav`);
    if (!s.say) return 0;
    run(PIPER, ['-m', VOICE, '-f', wav, '--length_scale', '1.08', '--sentence_silence', '0.25'], { input: s.say });
    return seconds(wav);
  });
  fs.writeFileSync(path.join(dir, 'voice.json'), JSON.stringify(durs));
  console.log(v.id, 'voice', durs.reduce((a, b) => a + b, 0).toFixed(1) + 's over', durs.length, 'steps');
}

function final(v) {
  const dir = path.join(BUILD, v.id);
  const tl = JSON.parse(fs.readFileSync(path.join(dir, 'timeline.json'), 'utf8'));
  const raw = path.join(dir, 'raw.webm');
  const len = tl.end - tl.trim;
  const inputs = ['-y', '-ss', tl.trim.toFixed(3), '-i', raw];
  const audio = [];
  tl.steps.forEach((s, i) => {
    const wav = path.join(dir, `say-${i + 1}.wav`);
    if (!v.steps[i].say || !fs.existsSync(wav)) return;
    inputs.push('-i', wav);
    const ms = Math.max(0, Math.round((s.start - tl.trim + 0.25) * 1000));
    audio.push(`[${audio.length + 1}:a]aresample=48000,adelay=${ms}|${ms}[a${audio.length + 1}]`);
  });
  const caps = tl.steps.map((s, i) => {
    const f = path.join(dir, `cap-${i + 1}.txt`);
    fs.writeFileSync(f, wrap(v.steps[i].cap));
    const a = Math.max(0, s.start - tl.trim); const b = i + 1 < tl.steps.length ? tl.steps[i + 1].start - tl.trim : len + 1;
    const twoLines = wrap(v.steps[i].cap).includes('\n');
    return `drawtext=fontfile=${FONT}:textfile=${f}:fontcolor=white:fontsize=32:line_spacing=10:x=(w-text_w)/2:y=${VIDEO_H}+(${BAND}-text_h)/2${twoLines ? '' : ''}:enable='between(t,${a.toFixed(2)},${b.toFixed(2)})'`;
  });
  const vf = `[0:v]fps=25,scale=${W}:${VIDEO_H}:flags=lanczos,pad=${W}:${VIDEO_H + BAND}:0:0:color=0x10291f,drawbox=x=0:y=${VIDEO_H}:w=${W}:h=4:color=0xf59e0b:t=fill,${caps.join(',')}[v]`;
  const mix = audio.length ? `${audio.join(';')};${audio.map((_, i) => `[a${i + 1}]`).join('')}amix=inputs=${audio.length}:normalize=0:dropout_transition=0,volume=1.0,alimiter=limit=0.9,apad[aout]` : '';
  fs.mkdirSync(OUT, { recursive: true });
  const mp4 = path.join(OUT, `${v.id}.mp4`);
  const args = [...inputs, '-filter_complex', [vf, mix].filter(Boolean).join(';'), '-map', '[v]', ...(audio.length ? ['-map', '[aout]'] : []),
    '-t', len.toFixed(2), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(v.crf || 30), '-tune', 'stillimage', '-pix_fmt', 'yuv420p', '-g', '125',
    '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-movflags', '+faststart', mp4];
  run('ffmpeg', args);
  const posterAt = v.posterStep ? Math.max(0.5, tl.steps[v.posterStep - 1].end - tl.trim - 0.6) : Math.min(len - 1, 6);
  run('ffmpeg', ['-y', '-ss', posterAt.toFixed(2), '-i', mp4, '-frames:v', '1', '-vf', `crop=${W}:${VIDEO_H}:0:0,scale=640:-2`, '-q:v', '4', path.join(OUT, `${v.id}.jpg`)]);
  const size = fs.statSync(mp4).size;
  console.log(v.id, 'final', seconds(mp4).toFixed(1) + 's', (size / 1048576).toFixed(2) + ' MB');
}

const [phase, id] = process.argv.slice(2);
const v = VIDEOS.find((x) => x.id === id);
if (!v) { console.error('Unknown video', id); process.exit(1); }
if (phase === 'tts') tts(v); else if (phase === 'final') final(v); else { console.error('tts or final'); process.exit(1); }
