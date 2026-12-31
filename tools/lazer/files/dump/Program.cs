// usage: oracle <list.txt (one path per line)> <out.jsonl>
// one JSON object per line, in list order: what lazer holds after decoding and after building the playable mania beatmap
using System.Text.Json;
using System.Text.Json.Serialization;
using osu.Framework.Logging;
using osu.Game.Audio;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.ControlPoints;
using osu.Game.Beatmaps.Formats;
using osu.Game.Beatmaps.Legacy;
using osu.Game.IO;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Beatmaps;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Objects.Legacy;
using osu.Game.Rulesets.Objects.Types;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Taiko;
using osu.Game.Storyboards;

var opts = new JsonSerializerOptions { NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
var log = new List<string>();
Logger.Level = LogLevel.Verbose;
Logger.NewEntry += e => { lock (log) log.Add(e.Message); };
var mania = new ManiaRuleset();
Decoder.RegisterDependencies(new Store([new OsuRuleset(), new TaikoRuleset(), new CatchRuleset(), mania]));

using var w = new StreamWriter(args[1]);
foreach (var path in File.ReadLines(args[0]))
{
    lock (log) log.Clear();
    var o = new Dictionary<string, object> { ["file"] = path };
    try { one(path, o); }
    catch (Exception e) { o["error"] = e.GetType().Name + ": " + e.Message; }
    lock (log) o["dropped"] = log.Where(l => l.StartsWith("Failed to process line ")).Select(l => int.Parse(l.Split(' ')[4])).ToList();
    lock (log) o["log"] = log.Where(l => !l.Contains("into \"  \"") || l.StartsWith("Failed")).ToList();
    w.WriteLine(JsonSerializer.Serialize(o, opts));
}

void one(string path, Dictionary<string, object> o)
{
    var bytes = File.ReadAllBytes(path);
    using var r = new LineBufferedReader(new MemoryStream(bytes));
    var bm = Decoder.GetDecoder<Beatmap>(r).Decode(r);
    var i = bm.BeatmapInfo; var m = bm.Metadata; var d = bm.Difficulty;
    o["version"] = bm.BeatmapVersion;
    o["ruleset"] = i.Ruleset.OnlineID;
    o["meta"] = new { m.Title, m.TitleUnicode, m.Artist, m.ArtistUnicode, Creator = m.Author.Username, Version = i.DifficultyName, m.Source, m.Tags, m.PreviewTime, m.AudioFile, m.BackgroundFile, BeatmapID = i.OnlineID, SetID = i.BeatmapSet?.OnlineID };
    o["diff"] = new { d.CircleSize, d.OverallDifficulty, d.DrainRate, d.ApproachRate, d.SliderMultiplier, d.SliderTickRate };
    o["misc"] = new { bm.AudioLeadIn, bm.StackLeniency, bm.SpecialStyle, bm.LetterboxInBreaks, bm.WidescreenStoryboard, bm.EpilepsyWarning, bm.SamplesMatchPlaybackRate, Countdown = bm.Countdown.ToString(), bm.CountdownOffset, bm.Bookmarks, bm.DistanceSpacing, i.BeatDivisor, bm.GridSize, bm.TimelineZoom,
        Breaks = bm.Breaks.Select(b => new[] { b.StartTime, b.EndTime }) };
    var cp = (LegacyControlPointInfo)bm.ControlPointInfo;
    o["timing"] = cp.TimingPoints.Select(t => new object[] { t.Time, t.BeatLength, t.TimeSignature.Numerator, t.OmitFirstBarLine });
    o["effect"] = cp.EffectPoints.Select(t => new object[] { t.Time, t.ScrollSpeed, t.KiaiMode });
    o["difficulty"] = cp.DifficultyPoints.Select(t => new object[] { t.Time, t.SliderVelocity, t.GenerateTicks });
    o["sample"] = cp.SamplePoints.Select(t => new object[] { t.Time, t.SampleBank, t.SampleVolume, t.ApplyTo(new ConvertHitObjectParser.LegacyHitSampleInfo("x")).Suffix, t.ApplyTo(new ConvertHitObjectParser.LegacyHitSampleInfo("x")).UseBeatmapSamples });
    // what each object line says itself, before timing points fill in bank, volume and index
    var spy = new Spy(bm.BeatmapVersion);
    using (var r3 = new LineBufferedReader(new MemoryStream(bytes))) { int keep = log.Count; spy.Decode(r3); lock (log) log.RemoveRange(keep, log.Count - keep); }
    var own = spy.Own.OrderBy(h => h.StartTime).ToList();
    o["own"] = own.Count == bm.HitObjects.Count ? own.Select(h => samples(h.Samples)) : null;
    o["raw"] = bm.HitObjects.Select(h => new object[] { h.GetType().Name, (h as IHasXPosition)?.X, h.StartTime, (h as IHasDuration)?.EndTime });
    using (var r2 = new LineBufferedReader(new MemoryStream(bytes)))
    {
        var keep = log.Count;
        try { var sb = Decoder.GetDecoder<Storyboard>(r2).Decode(r2); o["story"] = sb.Layers.Select(l => l.Name + ":" + l.Elements.Count); } catch (Exception e) { o["story"] = e.GetType().Name; }
        lock (log) log.RemoveRange(keep, log.Count - keep);
    }
    if (i.Ruleset.OnlineID != 3) return;
    try
    {
        var conv = new ManiaBeatmapConverter(bm, mania);
        o["keys"] = conv.TotalColumns;
        var play = new FlatWorkingBeatmap(bm).GetPlayableBeatmap(mania.RulesetInfo);
        if (args.Length > 2)
        {
            using var tw = new StreamWriter(Path.Combine(args[2], Path.GetFileName(path)), false, new System.Text.UTF8Encoding(false));
            new LegacyBeatmapEncoder(play, null, null).Encode(tw);
        }
        o["common"] = play.GetMostCommonBeatLength();
        o["notes"] = play.HitObjects.Cast<ManiaHitObject>().Select(h => new object[] {
            h.Column, h.StartTime, (h as HoldNote)?.EndTime, samples(h.Samples),
            h is HoldNote n ? n.NodeSamples.Select(samples) : null, (h as HoldNote)?.PlaySlidingSamples });
    }
    catch (Exception e) { o["convertError"] = e.GetType().Name + ": " + e.Message; }
}

object samples(IList<HitSampleInfo> s) => s.Select(x => string.Join('|', x.Name, x.Bank, x.Suffix, x.Volume, x.UseBeatmapSamples, x.EditorAutoBank,
    x is ConvertHitObjectParser.LegacyHitSampleInfo l ? l.IsLayered + "" + l.BankSpecified : "", (x as ConvertHitObjectParser.FileHitSampleInfo)?.Filename)).ToList();

class Spy(int version) : LegacyBeatmapDecoder(version)
{
    public readonly List<osu.Game.Rulesets.Objects.HitObject> Own = [];
    private readonly ConvertHitObjectParser parser = (ConvertHitObjectParser)Activator.CreateInstance(typeof(ConvertHitObjectParser), System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance, null, [version < 5 ? 24.0 : 0.0, version], null);
    protected override void ParseLine(Beatmap beatmap, Section section, string line, bool isPrimaryStream)
    {
        if (section == Section.HitObjects) { try { Own.Add(parser.Parse(line)); } catch { } return; }
        base.ParseLine(beatmap, section, line, isPrimaryStream);
    }
}

class Store : RulesetStore
{
    public Store(Ruleset[] all) => AvailableRulesets = all.Select(r => r.RulesetInfo).ToList();
    public override IEnumerable<RulesetInfo> AvailableRulesets { get; }
}
