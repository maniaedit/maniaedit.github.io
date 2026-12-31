using System.Reflection;
using System.Text.Json;
using osu.Framework;
using osu.Framework.Allocation;
using osu.Framework.Graphics;
using osu.Framework.Graphics.Containers;
using osu.Framework.Platform;
using osu.Framework.Timing;
using osu.Game;
using osu.Game.Beatmaps;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Beatmaps;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Mania.UI;
using osu.Game.Rulesets.Mods;
using osu.Game.Rulesets.Objects;
using osu.Game.Rulesets.Objects.Drawables;
using osu.Game.Rulesets.Objects.Types;
using osu.Game.Rulesets.Timing;
using osu.Game.Rulesets.UI.Scrolling;
using osu.Game.Skinning;
using osuTK;

// usage: oracle scroll <out.jsonl> <drawEvery> <files...>
//        oracle edit ...
var mode = args[0];
using var host = new Headless("oracle" + Environment.ProcessId);
Game game = mode == "edit" ? new EditGame(args.Skip(1).ToArray()) : new ScrollGame(args[1], int.Parse(args[2]), args.Skip(3).ToArray());
host.Run(game);
Environment.Exit(Shared.Failed ? 1 : 0);

public static class Shared { public static bool Failed;
  public static string D(double v) => v.ToString("R", System.Globalization.CultureInfo.InvariantCulture);
  public static readonly JsonSerializerOptions J = new() { NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowNamedFloatingPointLiterals };
}

public class Headless : HeadlessGameHost {
  readonly string dir;
  public Headless(string n) : base(n, new HostOptions { IPCPipeName = null }, realtime: false) { dir = Path.Combine(AppContext.BaseDirectory, "../../../tmp", n); Directory.CreateDirectory(dir); }
  public override IEnumerable<string> UserStoragePaths => new[] { dir };
}

public partial class ScrollGame : OsuGameBase {
  readonly string outPath; readonly int drawEvery; readonly Queue<string> files; StreamWriter w;
  readonly ManualClock clock = new() { IsRunning = true };
  DrawableManiaRuleset cur; string curFile; int wait; bool draw; Container box; Queue<double> seeks; List<object> drawn; object pending;
  int done; readonly System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
  public ScrollGame(string o, int de, string[] f) { outPath = o; drawEvery = de; files = new(f); }
  protected override void LoadComplete() {
    base.LoadComplete();
    w = new StreamWriter(outPath);
    var want = Environment.GetEnvironmentVariable("SKIN");
    if (want != null) SkinManager.CurrentSkinInfo.Value = SkinManager.GetAllUsableSkins().First(s => s.PerformRead(x => x.Name.Contains(want)));
    Add(box = new Container { Size = Environment.GetEnvironmentVariable("SIZE") is string z ? new Vector2(float.Parse(z.Split('x')[0]), float.Parse(z.Split('x')[1])) : new Vector2(1366, 768) });
  }
  protected override void Update() {
    base.Update();
    try { step(); } catch (Exception e) { Console.Error.WriteLine($"{curFile}: {e}"); w.WriteLine(JsonSerializer.Serialize(new { file = curFile, error = e.GetBaseException().Message })); if (cur != null) box.Clear(); cur = null; Shared.Failed = true; }
  }
  bool ended; int warm = 20;
  void step() {
    if (ended || warm-- > 0) return;
    warm = 0;
    if (cur == null) {
      if (files.Count == 0) { ended = true; w.Dispose(); Console.WriteLine($"{done} maps {sw.Elapsed.TotalSeconds:f1}s"); Exit(); return; }
      curFile = files.Dequeue();
      var ruleset = new ManiaRuleset();
      FlatWorkingBeatmap wb;
      if (Environment.GetEnvironmentVariable("FORCE3") == "1") {
        // in memory only: read any map as a mania map, to use its timing
        var text = File.ReadAllText(curFile);
        text = System.Text.RegularExpressions.Regex.IsMatch(text, @"(?m)^Mode\s*:") ? System.Text.RegularExpressions.Regex.Replace(text, @"(?m)^Mode\s*:\s*\d", "Mode: 3") : text;
        using var rd = new osu.Game.IO.LineBufferedReader(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(text)));
        wb = new FlatWorkingBeatmap(osu.Game.Beatmaps.Formats.Decoder.GetDecoder<Beatmap>(rd).Decode(rd));
      } else wb = new FlatWorkingBeatmap(curFile);
      if (wb.Beatmap.BeatmapInfo.Ruleset.OnlineID != 3) { w.WriteLine(JsonSerializer.Serialize(new { file = curFile, skip = "not mania" })); return; }
      var pb = wb.GetPlayableBeatmap(ruleset.RulesetInfo);
      clock.CurrentTime = -1e7;
      cur = (DrawableManiaRuleset)ruleset.CreateDrawableRulesetWith(pb);
      cur.Clock = new FramedClock(clock);
      box.Child = Environment.GetEnvironmentVariable("SKIN") != null ? new RulesetSkinProvidingContainer(ruleset, pb, null) { Child = cur } : cur; wait = 3; pending = null; draw = drawEvery > 0 && done % drawEvery == 0;
      return;
    }
    if (!cur.IsLoaded || --wait > 0) return;
    if (pending == null) {
      pending = dump(); seeks = new(); drawn = new();
      if (draw) {
        var rnd = new Random(done);
        foreach (var h in cur.Beatmap.HitObjects.OrderBy(_ => rnd.Next()).Take(12)) seeks.Enqueue(Math.Floor(h.StartTime - rnd.NextDouble() * 900) - 0.25);
        if (seeks.Count > 0) { clock.CurrentTime = seeks.Peek(); wait = 3; return; }
      }
    }
    else if (seeks.Count > 0) {
      double now = seeks.Dequeue();
      var col = cur.Playfield.Stages[0].Columns;
      var list = new List<object>();
      foreach (var c in col) foreach (var o in c.HitObjectContainer.AliveObjects) list.Add(new object[] { c.Index, o.HitObject.StartTime, o.HitObject.GetEndTime(), o.Y, o.HitObject is HoldNote ? o.Height : 0 });
      var bl = new List<object>();
      foreach (var o in cur.Playfield.Stages[0].HitObjectContainer.AliveObjects) bl.Add(new object[] { o.HitObject.StartTime, o.Y });
      if (Environment.GetEnvironmentVariable("GEOM") == "1") {
        var st = cur.Playfield.Stages[0]; var q = st.ScreenSpaceDrawQuad; var h0 = st.Columns[0].HitObjectContainer.ScreenSpaceDrawQuad; var bx = box.ScreenSpaceDrawQuad;
        float H = bx.Height; string P(float v) => (v / H * 100).ToString("f2") + "%";
        Console.WriteLine($"GEOM skin={SkinManager.CurrentSkinInfo.Value.PerformRead(z => z.Name)} box={bx.Width}x{bx.Height} timeRange={info0().TimeRange.Value:f3} scrollLength={st.Columns[0].HitObjectContainer.DrawHeight} stageTop={P(q.TopLeft.Y - bx.TopLeft.Y)} stageBottom={P(q.BottomLeft.Y - bx.TopLeft.Y)} travelTop={P(h0.TopLeft.Y - bx.TopLeft.Y)} hitLine={P(h0.BottomLeft.Y - bx.TopLeft.Y)} travel={P(h0.Height)} stageWidth={q.Width / bx.Width * 100:f1}%W colW={string.Join(",", st.Columns.Select(z => z.DrawWidth.ToString("f0")))}");
        foreach (var c in col) foreach (var o in c.HitObjectContainer.AliveObjects.Where(z => z.HitObject.StartTime > clock.CurrentTime && z.IsPresent).Take(1)) {
          var nq = o.ScreenSpaceDrawQuad; float line = h0.BottomLeft.Y; float expect = -o.Y / c.HitObjectContainer.DrawHeight * h0.Height;
          Console.WriteLine($"   {o.GetType().Name} t-now={o.HitObject.StartTime - cur.Playfield.Stages[0].Columns[0].HitObjectContainer.Time.Current:f1} Y={o.Y:f2} drawHeight={o.DrawHeight:f1} colWidth={o.DrawWidth:f1}  bottom edge is {line - nq.BottomLeft.Y:f2}px above line (time position {expect:f2})  noteHeight={P(nq.Height)}" + (o is osu.Game.Rulesets.Mania.Objects.Drawables.DrawableHoldNote hn ? $" head h={hn.Head.DrawHeight:f1} tail h={hn.Tail.DrawHeight:f1}, tail bottom above line {line - hn.Tail.ScreenSpaceDrawQuad.BottomLeft.Y:f2}, head bottom {line - hn.Head.ScreenSpaceDrawQuad.BottomLeft.Y:f2}" : ""));
        }
        foreach (var o in st.HitObjectContainer.AliveObjects.Where(z => z.HitObject.StartTime > clock.CurrentTime).Take(1)) Console.WriteLine($"   bar t-now={o.HitObject.StartTime - cur.Playfield.Stages[0].Columns[0].HitObjectContainer.Time.Current:f1} Y={o.Y:f2} centre above line {h0.BottomLeft.Y - o.ScreenSpaceDrawQuad.Centre.Y:f2} height={o.DrawHeight}");
      }
      drawn.Add(new { now = cur.Playfield.Stages[0].Columns[0].HitObjectContainer.Time.Current, notes = list, bars = bl });
      if (seeks.Count > 0) { clock.CurrentTime = seeks.Peek(); wait = 3; return; }
    }
    w.WriteLine(JsonSerializer.Serialize(new { map = pending, drawn }, Shared.J));
    box.Clear(); cur = null; done++;
    if (done % 200 == 0) Console.WriteLine($"{done} {sw.Elapsed.TotalSeconds:f1}s");
  }
  IScrollingInfo info0() => (IScrollingInfo)typeof(DrawableScrollingRuleset<ManiaHitObject>).GetProperty("ScrollingInfo").GetValue(cur);
  object dump() {
    var b = cur.Beatmap;
    var cps = (IEnumerable<MultiplierControlPoint>)typeof(DrawableScrollingRuleset<ManiaHitObject>).GetField("ControlPoints", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(cur);
    var info = (IScrollingInfo)typeof(DrawableScrollingRuleset<ManiaHitObject>).GetProperty("ScrollingInfo").GetValue(cur);
    var hoc = (ScrollingHitObjectContainer)cur.Playfield.Stages[0].Columns[0].HitObjectContainer;
    var barHoc = (ScrollingHitObjectContainer)cur.Playfield.Stages[0].HitObjectContainer;
    var rnd = new Random(curFile.GetHashCode(StringComparison.Ordinal) & 0);
    var notes = b.HitObjects.ToList();
    double lo = notes.Count > 0 ? notes.Min(n => n.StartTime) - 2000 : -1000, hi = notes.Count > 0 ? notes.Max(n => n.GetEndTime()) + 2000 : 60000;
    var times = notes.SelectMany(n => n is HoldNote h ? new[] { h.StartTime, h.EndTime } : new[] { n.StartTime }).ToList();
    if (times.Count == 0) times.Add(1000);
    var cpt = cps.Select(c => c.Time).ToList();
    var pairs = new List<double[]>();
    for (int i = 0; i < 400; i++) {
      double t = times[rnd.Next(times.Count)];
      double now = (i % 4) switch { 0 => t - rnd.NextDouble() * 1500, 1 => lo + rnd.NextDouble() * (hi - lo), 2 => cpt[rnd.Next(cpt.Count)] + rnd.Next(-2, 3), _ => t - rnd.NextDouble() * 100 };
      pairs.Add(new[] { t, now, (double)hoc.PositionAtTime(t, now) });
    }
    var bars = cur.BarLines.Select(x => x.StartTime).ToList();
    var barPairs = new List<double[]>();
    if (bars.Count > 0) for (int i = 0; i < 60; i++) { double t = bars[rnd.Next(bars.Count)]; double now = t - rnd.NextDouble() * 1500; barPairs.Add(new[] { t, now, (double)barHoc.PositionAtTime(t, now) }); }
    return new {
      file = curFile, algorithm = info.Algorithm.Value.GetType().Name, timeRange = info.TimeRange.Value, target = cur.TargetTimeRange, length = hoc.DrawHeight, barLength = barHoc.DrawHeight, columnHeight = cur.Playfield.Stages[0].Columns[0].DrawHeight,
      common = b.GetMostCommonBeatLength(), sm = b.Difficulty.SliderMultiplier,
      cps = cps.Select(c => new[] { c.Time, c.Multiplier }).ToList(),
      reds = b.ControlPointInfo.TimingPoints.Select(t => new[] { t.Time, t.BeatLength, t.TimeSignature.Numerator, t.OmitFirstBarLine ? 1 : 0 }).ToList(),
      notes = notes.Select(n => new[] { n.Column, n.StartTime, n.GetEndTime() }).ToList(),
      lns = notes.OfType<HoldNote>().Take(100).Select(h => new[] { h.StartTime, h.EndTime, (double)hoc.LengthAtTime(h.StartTime, h.EndTime) }).ToList(),
      pairs, bars = bars.Take(20000).ToList(), barCount = bars.Count, barPairs };
  }
}
