using System.Reflection;
using System.Globalization;
using osu.Framework.Allocation;
using osu.Framework.Graphics;
using osu.Framework.Graphics.Containers;
using osu.Framework.Testing;
using osu.Framework.Testing.Input;
using osu.Game;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.ControlPoints;
using osu.Game.Beatmaps.Formats;
using osu.Game.Database;
using osu.Game.IO;
using osu.Game.Overlays;
using osu.Game.Rulesets.Edit;
using osu.Game.Rulesets.Edit.Tools;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Beatmaps;
using osu.Game.Rulesets.Mania.Edit;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Mania.UI;
using osu.Game.Screens.Edit;
using osuTK;
using osuTK.Input;

public partial class Holder : Container {
  [Cached] public readonly OverlayColourProvider Colour = new(OverlayColourScheme.Aquamarine);
  [Cached] public readonly BindableBeatDivisor Divisor = new();
  [Cached] public readonly EditorClock Clock_;
  [Cached(typeof(EditorBeatmap)), Cached(typeof(IBeatSnapProvider))] public readonly EditorBeatmap Map;
  public ManiaHitObjectComposer Composer; public ManualInputManager Input;
  public Holder(IBeatmap b) {
    RelativeSizeAxes = Axes.Both;
    Map = new EditorBeatmap(b); Clock_ = new EditorClock(b, Divisor);
    Children = new Drawable[] { Clock_, Map, Input = new ManualInputManager { UseParentInput = false, RelativeSizeAxes = Axes.Both, Child = Composer = new ManiaHitObjectComposer(new ManiaRuleset()) { RelativeSizeAxes = Axes.Both } } };
  }
}

public partial class EditGame : OsuGameBase {
  readonly string[] a; Holder h; int wait = 40, stage; bool ended;
  public EditGame(string[] args) { a = args; }
  static string Map(string bl, string off, string notes) => $"osu file format v14\n\n[General]\nMode: 3\nAudioFilename: a.mp3\n\n[Difficulty]\nCircleSize:7\nOverallDifficulty:8\nHPDrainRate:8\nApproachRate:5\nSliderMultiplier:1.4\nSliderTickRate:1\n\n[TimingPoints]\n{off},{bl},4,1,0,70,1,0\n\n[HitObjects]\n{notes}";
  static IBeatmap Read(string text) { using var r = new LineBufferedReader(new MemoryStream(System.Text.Encoding.UTF8.GetBytes(text))); return new FlatWorkingBeatmap(Decoder.GetDecoder<Beatmap>(r).Decode(r)).GetPlayableBeatmap(new ManiaRuleset().RulesetInfo); }
  static string Encode(IBeatmap b) { var s = new StringWriter(); new LegacyBeatmapEncoder(b, null, null).Encode(s); return s.ToString(); }
  static string Objects(string t) => string.Join("\n", t.Replace("\r", "").Split('\n').SkipWhile(l => l != "[HitObjects]").Skip(1).Where(l => l != "").Select(l => "      " + l));
  string Legacy(IBeatmap b) {
    // what "Export > For compatibility (.osz)" does to the saved file: read again, MutateBeatmap, write
    var again = Read(Encode(b)); var ex = new LegacyBeatmapExporter(Storage);
    typeof(LegacyBeatmapExporter).GetMethod("MutateBeatmap", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(ex, new object[] { null, again });
    return Encode(again);
  }
  void Show(string title) {
    Console.WriteLine($"## {title}");
    foreach (var o in h.Map.HitObjects.Cast<ManiaHitObject>()) Console.WriteLine($"   col {o.Column} start {Shared.D(o.StartTime)}" + (o is HoldNote l ? $" end {Shared.D(l.EndTime)}" : ""));
    Console.WriteLine("   saved by the editor (.osu, also in .olz):\n" + Objects(Encode(h.Map)));
    Console.WriteLine("   export for compatibility (.osz):\n" + Objects(Legacy(h.Map)));
  }
  void Load(string bl, string off, string notes, int div, double seek) {
    Child = h = new Holder(Read(Map(bl, off, notes))); h.Divisor.Value = div; seekTo = seek; wait = 12;
  }
  double seekTo;
  Column Col(int i) => h.Composer.Playfield.Stages[0].Columns[i];
  void MoveTo(int col, double t) => h.Input.MoveMouseTo(Col(col).ScreenSpacePositionAtTime(t));
  void Tool(string name) { var tools = (IEnumerable<object>)typeof(HitObjectComposer<ManiaHitObject, ManiaAction>).GetProperty("CompositionTools", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(h.Composer); h.Composer.BlueprintContainer.CurrentTool = (CompositionTool)tools.First(t => t.GetType().Name.StartsWith(name)); }
  protected override void Update() {
    base.Update();
    if (ended || --wait > 0) return;
    try { step(); } catch (Exception e) { Console.WriteLine(e); Shared.Failed = true; ended = true; Exit(); }
  }
  void step() {
    if (h != null && h.Clock_.IsLoaded) { h.Clock_.Stop(); h.Clock_.Seek(1600); }
    const string chord = "36,192,1750,1,0,0:0:0:0:\n182,192,1750,1,0,0:0:0:0:\n329,192,1750,1,0,0:0:0:0:\n";
    wait = 6;
    switch (stage++) {
      case 0: LocalConfig.SetValue(osu.Game.Configuration.OsuSetting.EditorAutoSeekOnPlacement, false); Load("333.333333333333", "0", chord, 4, 1600); break;
      case 1: h.Clock_.Stop(); h.Clock_.Seek(1600); break;
      case 2: Console.WriteLine($"clock {h.Clock_.CurrentTime} timing {h.Map.HasTiming.Value} beat {Shared.D(h.Map.ControlPointInfo.TimingPoints[0].BeatLength)}"); Tool("Note"); break;
      case 3: MoveTo(1, 1745); break;
      case 4: h.Input.Click(MouseButton.Left); break;
      case 5: Show("click with the note tool in column 1 near the chord at 1750, snap 1/4, beat 333.333333333333, red line 0"); MoveTo(0, 1745); break;
      case 6: h.Input.Click(MouseButton.Left); break;
      case 7: Show("click again on column 0, which already holds a note at 1750"); Tool("Hold"); break;
      case 8: MoveTo(5, 1745); break;
      case 9: h.Input.PressButton(MouseButton.Left); break;
      case 10: MoveTo(5, 2080); break;
      case 11: h.Input.ReleaseButton(MouseButton.Left); break;
      case 12: Show("drag a hold note from 1750 to 2083.33"); Load("333.333333333333", "0", chord + "475,192,1750,128,0,2083:0:0:0:0:\n475,192,2750,128,0,2752:0:0:0:0:\n36,192,2333,1,0,0:0:0:0:\n", 4, 1600); break;
      case 13: h.Map.SnapAllHitObjectsToCurrentDivisor(); break;
      case 14: Show("Timing > Snap all notes to current snap divisor (1/4)"); Load("333.333333333333", "0.75", chord, 4, 1600); break;
      case 15: h.Clock_.Stop(); h.Clock_.Seek(1600); break;
      case 16: Tool("Note"); break;
      case 17: MoveTo(1, 1745); break;
      case 18: h.Input.Click(MouseButton.Left); break;
      case 19: Show("same click, red line at 0.75"); Snap(); break;
      default: ended = true; Exit(); break;
    }
  }
  void Snap2() {
    // several red lines, any time: the snapped time and the divisor lazer calls it
    using var w = new StreamWriter(a[0] + ".multi"); var r = new Random(11);
    int[] divs = { 1, 2, 3, 4, 6, 8, 12, 16 };
    for (int i = 0; i < 4000; i++) {
      var c = new ControlPointInfo(); var reds = new List<string>(); double t = r.Next(-500, 2000);
      for (int k = r.Next(1, 6); k > 0; k--) { double bl = r.Next(8) == 0 ? 6 + r.NextDouble() * 60 : 60000 / Math.Round(60 + r.NextDouble() * 240, 1); c.Add(t, new TimingControlPoint { BeatLength = bl }); reds.Add(Shared.D(t) + ":" + Shared.D(bl)); t += r.Next(3) switch { 0 => bl * r.Next(1, 30), 1 => r.Next(1, 9000), _ => Math.Floor(bl * r.Next(1, 200)) }; }
      for (int j = 0; j < 25; j++) { double x = r.NextDouble() * (t + 3000) - 500; int div = divs[r.Next(8)]; double z = c.GetClosestSnappedTime(x, div); w.WriteLine($"{string.Join(",", reds)} {div} {Shared.D(x)} {Shared.D(z)} {c.GetClosestBeatDivisor(Math.Floor(z))}"); }
    }
  }
  void Snap() {
    Snap2();
    // lazer's snapping for many beat lengths, offsets, divisors
    using var w = new StreamWriter(a[0]); var r = new Random(7);
    double[] bpms = { 60, 90, 95, 100, 110, 120, 128, 130, 140, 150, 155, 160, 165, 170, 172, 174, 175, 178, 180, 182, 184, 185, 188, 190, 192, 195, 200, 210, 220, 222.22, 230, 240, 250, 260, 270, 280, 300, 320, 340, 360 };
    int[] divs = { 1, 2, 3, 4, 6, 8, 12, 16 };
    for (int i = 0; i < 300000; i++) {
      double bl = 60000 / bpms[r.Next(bpms.Length)]; if (r.Next(2) == 0) bl = double.Parse(bl.ToString("F12", CultureInfo.InvariantCulture), CultureInfo.InvariantCulture);
      double off = r.Next(3) switch { 0 => 0, 1 => r.Next(0, 3000), _ => Math.Round(r.NextDouble() * 3000, 3) };
      var c = new ControlPointInfo(); c.Add(off, new TimingControlPoint { BeatLength = bl });
      int div = divs[r.Next(8)]; int n = r.Next(0, 600 * div); double t = off + n * bl / div + (r.NextDouble() - .5) * bl / div * .9;
      w.WriteLine($"{Shared.D(off)} {Shared.D(bl)} {div} {n} {Shared.D(t)} {Shared.D(c.GetClosestSnappedTime(t, div))}");
    }
  }
}
