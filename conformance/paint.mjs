import { capture } from "./screenshot.mjs";

// Translate fixture values into browser declarations. Compose maps the same inputs to typed styles.
export function paint(element, fixture) {
  const { color, radius, border, opacity, transform, origin, filter, polygon, shadow, gradient } = fixture;
  const style = element.style;
  if (color) style.backgroundColor = color;
  if (radius) style.borderRadius = radius;
  if (border) {
    const [width, kind, color] = border;
    style.border = `${width}px ${kind} ${color}`;
  }
  if (opacity !== undefined) style.opacity = opacity;
  if (transform) style.transform = transform.map(([name, ...values]) => {
    const unit = name === "translate" ? "px" : name === "rotate" ? "deg" : "";
    return `${name}(${values.map(value => value + unit).join(",")})`;
  }).join(" ");
  if (origin) style.transformOrigin = origin.map(value => `${value}%`).join(" ");
  if (filter) style.filter = filter.map(([name, value]) => `${name}(${value})`).join(" ");
  if (polygon) style.clipPath = `polygon(${polygon.map(([x,y]) => `${x}% ${y}%`).join(",")})`;
  if (shadow) {
    const [x,y,blur,spread,color,inset] = shadow;
    style.boxShadow = `${inset ? "inset " : ""}${x}px ${y}px ${blur}px ${spread}px ${color}`;
  }
  if (gradient) {
    const colors = gradient.colors.join(",");
    style.backgroundImage = gradient.kind === "linear" ?
      `linear-gradient(${gradient.angle}deg,${colors})` : `radial-gradient(${colors})`;
    if (gradient.size) style.backgroundSize = gradient.size.map(value => `${value}px`).join(" ");
    if (gradient.noRepeat) style.backgroundRepeat = "no-repeat";
  }
}

export async function readPixels(page, points) {
  const screenshot = await capture(page);
  return page.evaluate(async ({ screenshot, points }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${screenshot}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    return points.map(([x,y]) => Array.from(context.getImageData(x, y, 1, 1).data));
  }, { screenshot: screenshot.toString("base64"), points });
}
