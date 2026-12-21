export async function motionCases(browser, fixtures) {
  const cases = {};
  for (const fixture of fixtures) {
    const page = await browser.newPage({ reducedMotion: fixture.reduced ? "reduce" : "no-preference" });
    try {
      cases[fixture.name] = await page.evaluate(f => {
        const subject = document.createElement("div");
        subject.id = "poster";
        document.body.style.margin = "0";
        const style = document.createElement("style");
        const duration = `${f.duration}ms`;
        const delay = `${f.delay ?? 0}ms`;
        const timing = f.easing ?? "linear";
        const selector = "#poster";
        const declaration = value => `${f.property}: ${value};`;
        const rules = [];
        const value = () => {
          const computed = getComputedStyle(subject).getPropertyValue(f.property);
          if (f.property === "transform") {
            const matrix = computed === "none" ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(computed);
            return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f];
          }
          if (f.property.endsWith("color")) {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 1;
            const ctx = canvas.getContext("2d");
            ctx.fillStyle = computed;
            ctx.fillRect(0, 0, 1, 1);
            return Array.from(ctx.getImageData(0,0,1,1).data);
          }
          return parseFloat(computed);
        };
        if (f.kind === "keyframes") {
          const keyframes = Object.entries(f.frames).map(([offset, value]) => `${100 * Number(offset)}% {${declaration(value)}}`).join("");
          rules.push(`@keyframes kiln-sample {${keyframes}}`);
          rules.push(`${selector} {${declaration(f.from)} animation: kiln-sample ${duration} ${timing} ${delay} ${f.iterations ?? 1} ${f.direction ?? "normal"} ${f.fill ?? "none"};}`);
        } else {
          rules.push(`${selector} {${declaration(f.starting ? f.to : f.from)} transition: ${f.property} ${duration} ${timing} ${delay};}`);
          if (f.starting) rules.push(`@starting-style {${selector} {${declaration(f.from)}}}`);
          if (f.reduced) rules.push(`@media (prefers-reduced-motion: reduce) {${selector} {transition: none;}}`);
        }
        style.textContent = rules.join("\n");
        document.head.append(style);
        document.body.append(subject);
        value();
        if (f.kind !== "keyframes" && !f.starting) subject.style.setProperty(f.property, f.to);
        value();
        let track = subject.getAnimations()[0];
        track?.pause();
        const frames = [];
        for (const time of f.times) {
          if (track) track.currentTime = time;
          frames.push(value());
        }
        if (f.cancel) {
          subject.style.transitionProperty = "none";
          frames.push(value());
        }
        if (f.reverse) {
          subject.style.setProperty(f.property, f.from);
          value();
          track = subject.getAnimations().at(-1);
          track?.pause();
          for (const time of f.reverse) {
            if (track) track.currentTime = time;
            frames.push(value());
          }
        }
        return frames;
      }, fixture);
    } finally {
      await page.close();
    }
  }
  return cases;
}
