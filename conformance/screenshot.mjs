/**
 * A screenshot of a page or a locator. On a loaded machine Chromium sometimes answers "Unable to capture
 * screenshot" although the page is fine; only that answer is asked for again, any other error is thrown.
 */
export async function capture(target, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await target.screenshot(options);
    } catch (error) {
      if (attempt === 5 || !String(error).includes("Unable to capture screenshot")) throw error;
      console.log(`Chromium gave no screenshot, attempt ${attempt}`);
      await new Promise(resolve => setTimeout(resolve, 500 * attempt));
    }
  }
}
