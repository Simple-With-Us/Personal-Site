import { expect, test } from "@playwright/test";

test("marker caching accepts rounded pixels but rejects stale canvas dimensions", async ({page}) => {
  await page.goto("/");
  const result = await page.evaluate(() => globalThis.eval(`(() => {
    const q = 1 + .75/W;
    on[1] = true; fit(ALLB,20);
    cv.width = Math.round(W*q); cv.height = Math.round(Hh*q);
    captureMarkerBackground(q);
    const valid = !!markerFrame;
    cv.width -= 1;
    captureMarkerBackground(q);
    const stale = !!markerFrame;
    size();
    return {valid, stale};
  })()`));
  expect(result).toEqual({valid:true, stale:false});
});

test("low-zoom marker updates match the full map, including the viewport edge", async ({page}) => {
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const run = (source: string) => globalThis.eval(source);
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const context = run("g") as CanvasRenderingContext2D;
    const canvas = context.canvas;
    const pixels = () => context.getImageData(0, 0, canvas.width, canvas.height);
    const results: Record<string, number> = {};
    async function compare(name: string, change: string) {
      // Both draws start with the same prior pixels, including fractional-DPR edges.
      const prior = pixels();
      run(change);
      await frame();
      const actual = pixels();
      context.putImageData(prior, 0, 0);
      run("paint(true)");
      const expected = pixels();
      let changed = 0;
      for (let i=0; i<actual.data.length; i++) {
        if (actual.data[i] !== expected.data[i]) changed++;
      }
      results[name] = changed;
    }
    run("on[1]=on[5]=on[0]=true;fit(ALLB,20);");
    await frame();
    await compare("new fix", "gps={x:(W*.5-ox)/s,y:(Hh*.5-oy)/s,acc:8};drawMarkers()");
    await compare("moving fix", "gps.x+=5;drawMarkers()");
    await compare("aging fix", "gps.last=true;drawMarkers()");
    await compare("edge", "gps.x=(W-.1-ox)/s;drawMarkers()");
    await compare("offscreen", "gps.x=(W+100-ox)/s;drawMarkers()");
    await compare("large radius", "gps.x=(W*.5-ox)/s;gps.acc=W/s;drawMarkers()");
    await compare("remove large radius", "gps=null;drawMarkers()");
    await compare("measurement", "meas=[[(W*.5-ox)/s,(Hh*.5-oy)/s]];drawMarkers()");
    await compare("opacity change after marker request", "drawMarkers();trs.d1=42;draw()");
    await compare("density first, then marker", "shade='den';draw();meas=null;drawMarkers()");
    await compare("fractional pan", "ox+=.375;oy-=.625;drawMarkers()");
    await compare("normal selection", "sel=K.findIndex(k=>k===1);drawMarkers()");
    await compare("date", "yr='jan';draw();drawMarkers()");
    return results;
  });
  for (const [scenario, changed] of Object.entries(result)) {
    expect(changed, scenario).toBe(0);
  }
});
