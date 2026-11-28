<script lang="ts">
  // Gray line map: day/night shading + the twilight band, computed in the browser
  // (no upstream). Low-precision NOAA solar position, good to well under a degree.
  import { LAND_PATH } from "../lib/worldLand";

  let { settings }: { settings: Record<string, any> } = $props();

  let lat = $derived(Number.isFinite(Number(settings.lat)) ? Number(settings.lat) : 35.3794);
  let lon = $derived(Number.isFinite(Number(settings.lon)) ? Number(settings.lon) : -78.7356);
  let place = $derived<string>(typeof settings.place === "string" ? settings.place : "");

  const RAD = Math.PI / 180;

  /** Subsolar point (declination, longitude) at a moment, in degrees. */
  function subsolar(ms: number): { dec: number; lon: number } {
    const n = (ms - 946728000000) / 86400000; // days since J2000.0
    const L = (280.46 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * RAD;
    const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    const eps = (23.439 - 0.0000004 * n) * RAD;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda)) / RAD;
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / RAD;
    const gmst = (280.46061837 + 360.98564736629 * n) % 360;
    let sl = (ra - gmst) % 360;
    if (sl > 180) sl -= 360;
    if (sl < -180) sl += 360;
    return { dec, lon: sl };
  }

  /** Sun altitude (degrees) at a point given the subsolar point. */
  function altitude(pLat: number, pLon: number, s: { dec: number; lon: number }): number {
    const v =
      Math.sin(pLat * RAD) * Math.sin(s.dec * RAD) +
      Math.cos(pLat * RAD) * Math.cos(s.dec * RAD) * Math.cos((pLon - s.lon) * RAD);
    return Math.asin(Math.max(-1, Math.min(1, v))) / RAD;
  }

  /** Sunrise/sunset (alt −0.833°) at the station for the local calendar day, by minute scan. */
  function riseSet(at: Date): { rise: Date | null; set: Date | null } {
    const start = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
    let rise: Date | null = null;
    let set: Date | null = null;
    let prev = altitude(lat, lon, subsolar(start)) + 0.833;
    for (let m = 1; m <= 1440; m++) {
      const t = start + m * 60000;
      const cur = altitude(lat, lon, subsolar(t)) + 0.833;
      if (prev < 0 && cur >= 0 && !rise) rise = new Date(t);
      if (prev >= 0 && cur < 0 && !set) set = new Date(t);
      prev = cur;
    }
    return { rise, set };
  }

  /** 6-character Maidenhead locator for a lat/lon. */
  function grid(pLat: number, pLon: number): string {
    const x = pLon + 180;
    const y = pLat + 90;
    const A = 65;
    return (
      String.fromCharCode(A + Math.floor(x / 20), A + Math.floor(y / 10)) +
      Math.floor((x % 20) / 2) +
      Math.floor(y % 10) +
      String.fromCharCode(97 + Math.floor((x % 2) * 12), 97 + Math.floor((y % 1) * 24))
    );
  }

  const pad = (n: number) => String(n).padStart(2, "0");
  const hhmm = (d: Date | null) => (d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "——:——");

  // ---- clock (1 s) and map (60 s) ticks ----
  let now = $state(new Date());
  let mapTick = $state(0);
  $effect(() => {
    const t1 = setInterval(() => (now = new Date()), 1000);
    const t2 = setInterval(() => mapTick++, 60_000);
    return () => {
      clearInterval(t1);
      clearInterval(t2);
    };
  });

  let utc = $derived(`${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`);
  let utcDate = $derived(`${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}`);
  let localTime = $derived(`${pad(now.getHours())}:${pad(now.getMinutes())}`);
  let tzName = $derived(
    new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
      .formatToParts(now)
      .find((p) => p.type === "timeZoneName")?.value ?? "",
  );
  // Rise/set only changes daily; recompute with the map tick, not every second.
  let rs = $derived.by(() => {
    void mapTick;
    return riseSet(new Date());
  });
  let myGrid = $derived(grid(lat, lon));

  // Gray-line windows: ±30 min around sunrise and sunset.
  let nextGray = $derived.by(() => {
    const t = now.getTime();
    const wins = [rs.rise, rs.set]
      .filter((d): d is Date => d !== null)
      .map((d) => ({ from: d.getTime() - 30 * 60000, to: d.getTime() + 30 * 60000 }));
    const open = wins.find((w) => t >= w.from && t <= w.to);
    if (open) return { open: true, mins: Math.round((open.to - t) / 60000) };
    const next = wins.find((w) => w.from > t);
    return next ? { open: false, mins: Math.round((next.from - t) / 60000) } : null;
  });
  const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

  // ---- map drawing ----
  let canvas = $state<HTMLCanvasElement | null>(null);
  let wrap = $state<HTMLDivElement | null>(null);
  let size = $state({ w: 0, h: 0 });
  const land = new Path2D(LAND_PATH);

  $effect(() => {
    if (!wrap) return;
    const ro = new ResizeObserver(([e]) => (size = { w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(wrap);
    return () => ro.disconnect();
  });

  function draw() {
    if (!canvas || size.w < 10 || size.h < 10) return;
    const dpr = window.devicePixelRatio || 1;
    // Fit a 2:1 equirectangular map inside the box.
    const mw = Math.min(size.w, size.h * 2);
    const mh = mw / 2;
    canvas.width = Math.round(mw * dpr);
    canvas.height = Math.round(mh * dpr);
    canvas.style.width = `${mw}px`;
    canvas.style.height = `${mh}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const css = getComputedStyle(canvas);
    const v = (name: string) => css.getPropertyValue(name).trim();
    const sx = canvas.width / 360;
    const sy = canvas.height / 180;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = v("--panel-black");
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    ctx.fillStyle = v("--bezel-line");
    ctx.fill(land);
    ctx.lineWidth = 0.35;
    ctx.strokeStyle = v("--chart-ink-dim");
    ctx.globalAlpha = 0.5;
    ctx.stroke(land);
    ctx.globalAlpha = 1;

    // Night + twilight, 0.5° cells: darker the deeper the sun is below the horizon,
    // with the gray-line band (sun between +1° and −6°) tinted phosphor.
    const s = subsolar(Date.now());
    const cols = 720;
    const rows = 360;
    const off = document.createElement("canvas");
    off.width = cols;
    off.height = rows;
    const octx = off.getContext("2d")!;
    const img = octx.createImageData(cols, rows);
    const ph = parseColor(v("--phosphor"));
    for (let r = 0; r < rows; r++) {
      const pLat = 90 - (r + 0.5) / 2;
      for (let c = 0; c < cols; c++) {
        const pLon = (c + 0.5) / 2 - 180;
        const alt = altitude(pLat, pLon, s);
        const i = (r * cols + c) * 4;
        if (alt > -6 && alt < 1) {
          img.data[i] = ph[0];
          img.data[i + 1] = ph[1];
          img.data[i + 2] = ph[2];
          img.data[i + 3] = 70;
        } else if (alt <= -6) {
          img.data[i + 3] = Math.round(90 + Math.min(1, (-6 - alt) / 12) * 80);
        }
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);

    // Subsolar point and station marker.
    const px = (pLon: number) => ((pLon + 180) / 360) * canvas!.width;
    const py = (pLat: number) => ((90 - pLat) / 180) * canvas!.height;
    ctx.fillStyle = v("--phosphor");
    ctx.beginPath();
    ctx.arc(px(s.lon), py(s.dec), 4 * dpr, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = v("--chart-ink");
    ctx.lineWidth = 1.5 * dpr;
    const hx = px(lon);
    const hy = py(lat);
    ctx.beginPath();
    ctx.moveTo(hx - 6 * dpr, hy);
    ctx.lineTo(hx + 6 * dpr, hy);
    ctx.moveTo(hx, hy - 6 * dpr);
    ctx.lineTo(hx, hy + 6 * dpr);
    ctx.stroke();
  }

  /** "#rrggbb" or "rgb(r, g, b)" → [r, g, b]. */
  function parseColor(c: string): [number, number, number] {
    const hex = /^#([0-9a-f]{6})$/i.exec(c);
    if (hex) {
      const n = parseInt(hex[1], 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    const m = c.match(/\d+/g);
    return m && m.length >= 3 ? [Number(m[0]), Number(m[1]), Number(m[2])] : [232, 178, 58];
  }

  $effect(() => {
    void mapTick;
    void size;
    void lat;
    void lon;
    draw();
  });
</script>

<section class="panel">
  <p class="eyebrow">
    GRAY LINE{place ? ` · ${place.toUpperCase()}` : ""}
    <span class="age">{myGrid}</span>
  </p>

  <div class="body">
    <div class="map" bind:this={wrap}>
      <canvas bind:this={canvas} aria-label="World map with day, night and the gray line"></canvas>
    </div>

    <dl class="side data">
      <div class="utc readout">
        <dt>UTC</dt>
        <dd class="phosphor">{utc}</dd>
        <dd class="sub">{utcDate}</dd>
      </div>
      <div>
        <dt>LOCAL</dt>
        <dd>{localTime} <span class="sub">{tzName}</span></dd>
      </div>
      <div>
        <dt>SUNRISE</dt>
        <dd>{hhmm(rs.rise)}</dd>
      </div>
      <div>
        <dt>SUNSET</dt>
        <dd>{hhmm(rs.set)}</dd>
      </div>
      {#if nextGray}
        <div>
          <dt>GRAY LINE</dt>
          <dd class:open={nextGray.open}>
            {nextGray.open ? `OPEN · ${dur(nextGray.mins)} left` : `in ${dur(nextGray.mins)}`}
          </dd>
        </div>
      {/if}
    </dl>
  </div>
</section>

<style>
  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: 14px;
  }
  .map {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  canvas {
    display: block;
    border-radius: 3px;
  }

  .side {
    flex: 0 0 132px;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    justify-content: center;
  }
  dt {
    font-family: var(--font-display);
    font-size: 9px;
    letter-spacing: 0.18em;
    color: var(--chart-ink-dim);
  }
  dd {
    margin: 0;
    font-size: 15px;
    color: var(--chart-ink);
  }
  .utc dd.phosphor {
    font-size: 24px;
  }
  .sub {
    font-size: 10px;
    color: var(--chart-ink-dim);
  }
  dd.open {
    color: var(--phosphor);
  }
</style>
