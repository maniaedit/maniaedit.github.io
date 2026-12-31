// What the star rating calculator of lazer says.
//   stars <list of .osu files> <out.jsonl> [notes]   one line per file: rating, and with `notes` what it was given
//   maths <in> <out>                                 "pow base exponent" and "exp x" lines -> .NET's results
//   sorts <in> <out>                                 one list of numbers per line -> their old places in sorted order
//   colours <in> <out.jsonl>                         one rating per line -> colour, text colour, text
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using osu.Framework.Logging;
using osu.Game.Beatmaps;
using osu.Game.Beatmaps.Formats;
using osu.Game.Graphics;
using osu.Game.IO;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Catch;
using osu.Game.Rulesets.Mania;
using osu.Game.Rulesets.Mania.Difficulty;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Osu;
using osu.Game.Rulesets.Taiko;
using osu.Game.Utils;
using osuTK.Graphics;

CultureInfo.DefaultThreadCurrentCulture = CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
Logger.Level = LogLevel.Error;
var opts = new JsonSerializerOptions { NumberHandling = JsonNumberHandling.AllowNamedFloatingPointLiterals };
var mania = new ManiaRuleset();

switch (args[0])
{
    case "stars":
        Decoder.RegisterDependencies(new Store([new OsuRuleset(), new TaikoRuleset(), new CatchRuleset(), mania]));
        Console.WriteLine($"calculator version {new ManiaDifficultyCalculator(mania.RulesetInfo, new FlatWorkingBeatmap(new Beatmap())).Version}, {typeof(ManiaRuleset).Assembly.GetName().Version}, .NET {Environment.Version}");
        File.WriteAllLines(args[2], File.ReadLines(args[1]).AsParallel().AsOrdered().WithDegreeOfParallelism(3).Select(f => JsonSerializer.Serialize(rate(f), opts)));
        break;

    case "maths":
        File.WriteAllLines(args[2], File.ReadLines(args[1]).Select(l => l.Split(' ')).Select(l =>
            (l[0] == "pow" ? Math.Pow(double.Parse(l[1]), double.Parse(l[2])) : Math.Exp(double.Parse(l[1]))).ToString("R")));
        break;

    case "sorts":
        var sort = typeof(ManiaRuleset).Assembly.GetType("osu.Game.Rulesets.Mania.MathUtils.LegacySortHelper`1")!.MakeGenericType(typeof(int[])).GetMethod("Sort")!;
        File.WriteAllLines(args[2], File.ReadLines(args[1]).Select(l =>
        {
            var items = l.Split(',').Select((v, i) => new[] { int.Parse(v), i }).ToArray();
            sort.Invoke(null, [items, Comparer<int[]>.Create((a, b) => a[0] - b[0])]);
            return string.Join(',', items.Select(i => i[1]));
        }));
        break;

    case "colours":
        var colours = new OsuColour();
        File.WriteAllLines(args[2], File.ReadLines(args[1]).Select(double.Parse).Select(s => JsonSerializer.Serialize(new object[] {
            s, rgba(colours.ForStarDifficulty(s)), rgba(colours.ForStarDifficultyText(s)), s.FormatStarRating().ToString() }, opts)));
        break;
}

static float[] rgba(Color4 c) => [c.R * 255, c.G * 255, c.B * 255, c.A];

Dictionary<string, object> rate(string path)
{
    var o = new Dictionary<string, object> { ["file"] = path };
    try
    {
        using var r = new LineBufferedReader(File.OpenRead(path));
        var map = Decoder.GetDecoder<Beatmap>(r).Decode(r);
        o["ruleset"] = map.BeatmapInfo.Ruleset.OnlineID;
        if (map.BeatmapInfo.Ruleset.OnlineID != 3) return o;
        var working = new FlatWorkingBeatmap(map);
        var play = (osu.Game.Rulesets.Mania.Beatmaps.ManiaBeatmap)working.GetPlayableBeatmap(mania.RulesetInfo);
        o["keys"] = play.TotalColumns;
        o["count"] = play.HitObjects.Count;
        if (args.Length > 3) o["notes"] = play.HitObjects.Select(h => new object[] { h.Column, h.StartTime, (h as HoldNote)?.EndTime });
        o["stars"] = new ManiaDifficultyCalculator(mania.RulesetInfo, working).Calculate().StarRating;
    }
    catch (Exception e) { o["error"] = e.GetType().Name + ": " + e.Message.Split('\n')[0]; }
    return o;
}

class Store : RulesetStore
{
    public Store(Ruleset[] all) => AvailableRulesets = all.Select(r => r.RulesetInfo).ToList();
    public override IEnumerable<RulesetInfo> AvailableRulesets { get; }
}
