using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.Data.Sqlite;
using osu.Framework;
using osu.Framework.Allocation;
using osu.Framework.Extensions;
using osu.Framework.Logging;
using osu.Framework.Platform;
using osu.Game;
using osu.Game.Beatmaps;
using osu.Game.Collections;
using osu.Game.Database;
using osu.Game.Extensions;
using osu.Game.Online;
using osu.Game.Online.API;
using osu.Game.Online.API.Requests;
using osu.Game.Online.API.Requests.Responses;
using osu.Game.Overlays.Notifications;
using osu.Game.Rulesets;
using osu.Game.Rulesets.Mania.Objects;
using osu.Game.Rulesets.Objects.Types;
using osu.Game.Scoring;

// runner <storageRoot> <offline|online> step step ...
// steps: import:<file>[@<shown name>]  importpath:<file>  update:<file>  state  server:<file>  score  collect  offset  editsave:<diff>  notes  export:<dir>  batch:<file>
var root = args[0];
var host = new H(root);
Logger.NewEntry += e => { if (e.Target == LoggingTarget.Database || e.Level >= LogLevel.Important) if (!e.Message.Contains("schema")) Console.WriteLine($"   log[{e.Level}] {e.Message.Split('\n')[0]}{(e.Exception != null ? " :: " + e.Exception.GetBaseException().Message : "")}"); };
Directory.CreateDirectory(Path.Combine(root, "osu-import-oracle"));
// an online.db that exists stops the 'fetch the online cache' request; empty = no cached answers
var dbp = Path.Combine(root, "osu-import-oracle", "online.db"); if (!File.Exists(dbp)) File.WriteAllBytes(dbp, []);
var game = new G(args[1] == "online");
var t = Task.Factory.StartNew(() => host.Run(game), TaskCreationOptions.LongRunning);
for (int i = 0; i < 300 && !game.IsLoaded; i++) { if (t.IsFaulted) { Console.WriteLine(t.Exception); return 2; } Thread.Sleep(100); }
if (!game.IsLoaded) { Console.WriteLine("did not load"); return 3; }
Thread.Sleep(300);
foreach (var step in args.Skip(2)) {
  var i = step.IndexOf(':'); var (op, arg) = i < 0 ? (step, "") : (step[..i], step[(i + 1)..]);
  Console.WriteLine($"## {op} {Path.GetFileName(arg)}");
  await game.Step(op, arg);
}
host.Exit(); t.Wait(5000);
return 0;

class H : HeadlessGameHost {
  readonly string root;
  public H(string root) : base("osu-import-oracle", new HostOptions { PortableInstallation = false }, realtime: true) { this.root = root; }
  public override IEnumerable<string> UserStoragePaths => new[] { root };
}
class T : ImportTask {
  public T(Stream s, string n) : base(s, n) { }
  public override void DeleteFile() => Console.WriteLine($"   DeleteFile() called for {Path}");
}
partial class G : OsuGameBase {
  RealmAccess R => Dependencies.Get<RealmAccess>();
  readonly DummyAPIAccess api = new DummyAPIAccess();
  readonly List<APIBeatmap> server = new(); readonly Dictionary<string, APIBeatmap> byName = new();
  public G(bool online) {
    base.API = api;
    if (!online) { api.Logout(); }
    api.HandleRequest = r => {
      if (r is not GetBeatmapRequest q) return false;
      var hit = server.FirstOrDefault(b => b.Checksum == q.MD5Hash) ?? (q.Filename != null && byName.TryGetValue(q.Filename, out var f) ? f : null);
      if (hit == null) typeof(APIRequest).GetMethod("TriggerFailure", BindingFlags.Instance | BindingFlags.NonPublic)!.Invoke(q, new object[] { new Exception("404") });
      else typeof(APIRequest<APIBeatmap>).GetMethod("TriggerSuccess", BindingFlags.Instance | BindingFlags.NonPublic, new[] { typeof(APIBeatmap) })!.Invoke(q, new object[] { hit });
      return true;
    };
  }
  public override EndpointConfiguration CreateEndpoints() => new EndpointConfiguration { APIUrl = "http://localhost:9", WebsiteUrl = "http://localhost:9", SpectatorUrl = "http://localhost:9", MultiplayerUrl = "http://localhost:9", MetadataUrl = "http://localhost:9" };
  [BackgroundDependencyLoader] void load() {
    Ruleset.Value = RulesetStore.AvailableRulesets.First();
    BeatmapManager.PostNotification = n => { if (n is ProgressNotification p) notes.Add(p); else Console.WriteLine("   notification: " + n.Text); };
  }
  readonly List<ProgressNotification> notes = new();
  static string S(string s, int n = 5) => string.IsNullOrEmpty(s) ? "-" : s[..Math.Min(n, s.Length)];
  public async Task Step(string op, string arg) {
    switch (op) {
      case "import": { // the way osu.Android does it: a stream plus the shown file name, through OsuGameBase.Import
        var at = arg.LastIndexOf('@'); var (file, name) = at < 0 ? (arg, Path.GetFileName(arg)) : (arg[..at], arg[(at + 1)..]);
        notes.Clear();
        await Import(new ImportTask[] { new T(new MemoryStream(File.ReadAllBytes(file)), name) });
        Console.WriteLine($"   name '{name}': notifications={notes.Count} {string.Join(" | ", notes.Select(n => n.State + " / " + (n.State == ProgressNotificationState.Completed ? n.CompletionText : n.Text)))}");
        break; }
      case "importpath": { var tmp = Path.Combine(Path.GetTempPath(), Path.GetFileName(arg)); File.Copy(arg, tmp, true); notes.Clear(); await Import(tmp); Console.WriteLine($"   notifications={notes.Count}; file still there after import: {File.Exists(tmp)}"); if (File.Exists(tmp)) File.Delete(tmp); break; }
      case "batch": { await BeatmapManager.Import(new ImportTask[] { new T(new MemoryStream(File.ReadAllBytes(arg)), Path.GetFileName(arg)) }, new ImportParameters { Batch = true }); break; }
      case "server": R.Run(r => { foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => b.BeatmapSet?.DeletePending == false)) { var id = readId(b);
          if (id.bid <= 0) continue;
          var a = new APIBeatmap { OnlineID = id.bid, OnlineBeatmapSetID = id.sid, Status = BeatmapOnlineStatus.Ranked, Checksum = b.MD5Hash, AuthorID = 77, LastUpdated = DateTimeOffset.UnixEpoch.AddYears(50), BeatmapSet = new APIBeatmapSet { OnlineID = id.sid, Status = BeatmapOnlineStatus.Ranked, Ranked = DateTimeOffset.UnixEpoch.AddYears(51), Submitted = DateTimeOffset.UnixEpoch.AddYears(50) } };
          server.Add(a); byName[b.Path!] = a; } }); Console.WriteLine($"   fake server now knows {server.Count} maps (Ranked), found by checksum, else by file name"); break;
      case "requery": R.Run(r => { foreach (var s in r.All<BeatmapSetInfo>().ToArray().Where(s => !s.DeletePending)) Dependencies.Get<IBeatmapUpdater>().Process(s, MetadataLookupScope.OnlineFirst); }); break;
      case "score": R.Write(r => { foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending)) r.Add(new ScoreInfo { BeatmapInfo = b, BeatmapHash = b.Hash, Ruleset = b.Ruleset, TotalScore = 900000 }); }); break;
      case "collect": R.Write(r => r.Add(new BeatmapCollection("mine", r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending).Select(b => b.MD5Hash).ToList()))); break;
      case "offset": R.Write(r => { foreach (var b in r.All<BeatmapInfo>().ToArray()) { b.UserSettings.Offset = 12; b.LastPlayed = DateTimeOffset.UnixEpoch.AddYears(56); } foreach (var s in r.All<BeatmapSetInfo>().ToArray()) s.DateAdded = DateTimeOffset.UnixEpoch.AddYears(55); }); break;
      case "delete": R.Write(r => { foreach (var s in r.All<BeatmapSetInfo>().ToArray()) s.DeletePending = true; }); break;
      case "undeleteall": BeatmapManager.UndeleteAll(); break;
      case "editsave": { var done = new TaskCompletionSource(); Schedule(() => { try { var info = R.Run(r => r.All<BeatmapInfo>().ToArray().First(b => b.DifficultyName == arg && !b.BeatmapSet!.DeletePending).Detach()); var w = BeatmapManager.GetWorkingBeatmap(info); var pb = w.GetPlayableBeatmap(info.Ruleset); ((ManiaHitObject)pb.HitObjects[0]).StartTime += 3; BeatmapManager.Save(w.BeatmapInfo, pb); done.SetResult(); } catch (Exception e) { done.SetException(e); } }); await done.Task; break; }
      case "export": { var live = R.Run(r => r.All<BeatmapSetInfo>().ToArray().First(s => !s.DeletePending).ToLive(R)); using var fs = File.Create(arg); await (arg.EndsWith(".olz") ? new BeatmapExporter(Dependencies.Get<Storage>()) as LegacyExporter<BeatmapSetInfo> : new LegacyBeatmapExporter(Dependencies.Get<Storage>())).ExportToStreamAsync(live, fs, null!, default); break; }
      case "update": { var orig = R.Run(r => r.All<BeatmapSetInfo>().ToArray().First(s => !s.DeletePending).Detach()); await BeatmapManager.ImportAsUpdate(new ProgressNotification(), new T(new MemoryStream(File.ReadAllBytes(arg)), Path.GetFileName(arg)), orig); break; }
      case "bg": R.Run(r => { r.Refresh(); foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending)) { var f = b.Metadata.BackgroundFile; var hit = string.IsNullOrEmpty(f) ? null : b.BeatmapSet!.GetFile(f); var path = hit?.File.GetStoragePath(); string size = "none"; if (path != null) try { using var st = Dependencies.Get<Storage>().GetStorageForDirectory("files").GetStream(path); using var up = new osu.Framework.Graphics.Textures.TextureUpload(st); var d = up.Data; var c = d[0]; var e = d[^1]; size = $"{up.Width}x{up.Height} first={c.R},{c.G},{c.B},{c.A} last={e.R},{e.G},{e.B},{e.A}"; } catch (Exception e) { size = "FAILED " + e.GetType().Name; } var tex = BeatmapManager.GetWorkingBeatmap(b.Detach()).GetBackground(); Console.WriteLine($"   BG [{b.DifficultyName}] file={(f == "" ? "-" : f)} found={hit?.Filename ?? "-"} {size} texture={(tex == null ? "null" : tex.Width + "x" + tex.Height)}"); } }); break;
      case "state": R.Run(r => { r.Refresh(); State(r); }); break;
      case "notes": R.Run(r => { r.Refresh(); foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending && b.Ruleset.OnlineID == 3)) { var pb = BeatmapManager.GetWorkingBeatmap(b.Detach()).GetPlayableBeatmap(b.Ruleset); Console.WriteLine("   NOTES " + b.Path + " " + JsonSerializer.Serialize(pb.HitObjects.Cast<ManiaHitObject>().OrderBy(h => h.StartTime).Select(h => new double?[] { h.Column, h.StartTime, (h as IHasDuration)?.EndTime }))); } }); break;
      case "newdiff": case "copydiff": case "rename": { await OnUpdate(() => { var a = arg.Split('|'); var set = R.Run(r => r.All<BeatmapSetInfo>().ToArray().First(s => !s.DeletePending).Detach()); var info = set.Beatmaps.First(b => b.DifficultyName == a[0]); var w = BeatmapManager.GetWorkingBeatmap(info);
          if (op == "newdiff") { var n = BeatmapManager.CreateNewDifficulty(w.BeatmapSetInfo, w, RulesetStore.AvailableRulesets.First(x => x.ShortName == a[1])); Console.WriteLine($"   created [{n.BeatmapInfo.DifficultyName}] {n.BeatmapInfo.Path}"); }
          else if (op == "copydiff") { var n = BeatmapManager.CopyExistingDifficulty(w.BeatmapSetInfo, w); Console.WriteLine($"   copied [{n.BeatmapInfo.DifficultyName}] {n.BeatmapInfo.Path}"); }
          else { w.BeatmapInfo.DifficultyName = a[1]; BeatmapManager.Save(w.BeatmapInfo, w.GetPlayableBeatmap(info.Ruleset)); Console.WriteLine($"   renamed to {w.BeatmapInfo.Path}"); } }); break; }
      case "story": R.Run(r => { r.Refresh(); foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending)) { var w = BeatmapManager.GetWorkingBeatmap(b.Detach()); Console.WriteLine($"   STORY [{b.DifficultyName}] {string.Join(" ", w.Storyboard.Layers.Select(l => l.Name + ":" + l.Elements.Count))}"); } }); break;
      case "files": { Directory.CreateDirectory(arg); R.Run(r => { r.Refresh(); foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending)) { using var s = Dependencies.Get<Storage>().GetStorageForDirectory("files").GetStream(b.File!.File.GetStoragePath()); using var o = File.Create(Path.Combine(arg, b.Path!)); s.CopyTo(o); } }); break; }
      case "full": R.Run(r => { r.Refresh(); foreach (var b in r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending)) { var w = BeatmapManager.GetWorkingBeatmap(b.Detach()); object notes = null, keys = null, stars = null; if (b.Ruleset.OnlineID == 3) { var pb = w.GetPlayableBeatmap(b.Ruleset); notes = pb.HitObjects.Cast<ManiaHitObject>().OrderBy(h => h.StartTime).ThenBy(h => h.Column).Select(h => new double?[] { h.Column, h.StartTime, (h as IHasDuration)?.EndTime }); keys = ((osu.Game.Rulesets.Mania.Beatmaps.ManiaBeatmap)pb).TotalColumns; try { stars = b.Ruleset.CreateInstance().CreateDifficultyCalculator(w).Calculate().StarRating; } catch (Exception e) { stars = e.Message; } }
          var m = b.Metadata; Console.WriteLine("FULL " + JsonSerializer.Serialize(new { path = b.Path, name = b.DifficultyName, m.Title, m.TitleUnicode, m.Artist, m.ArtistUnicode, Creator = m.Author.Username, m.Source, m.Tags, m.PreviewTime, mode = b.Ruleset.OnlineID, hp = b.Difficulty.DrainRate, od = b.Difficulty.OverallDifficulty, cs = b.Difficulty.CircleSize, id = b.OnlineID, set = b.BeatmapSet!.OnlineID, audio = b.BeatmapSet.GetPathForFile(m.AudioFile) != null, bg = b.BeatmapSet.GetPathForFile(m.BackgroundFile) != null, keys, stars, notes }, new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping, NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowNamedFloatingPointLiterals })); } }); break;
      default: throw new Exception(op);
    }
  }
  Task OnUpdate(Action a) { var done = new TaskCompletionSource(); Schedule(() => { try { a(); } catch (Exception e) { Console.WriteLine("   THROWN " + e.GetType().Name + ": " + e.Message); } done.SetResult(); }); return done.Task; }
  (int bid, int sid) readId(BeatmapInfo b) { using var s = Dependencies.Get<Storage>().GetStorageForDirectory("files").GetStream(b.File!.File.GetStoragePath()); var x = new StreamReader(s).ReadToEnd(); int f(string k) { var m = System.Text.RegularExpressions.Regex.Match(x, $"^{k}:(-?\\d+)", System.Text.RegularExpressions.RegexOptions.Multiline); return m.Success ? int.Parse(m.Groups[1].Value) : -1; } return (f("BeatmapID"), f("BeatmapSetID")); }
  void State(Realms.Realm r) {
    var sets = r.All<BeatmapSetInfo>().ToArray();
    Console.WriteLine($"   sets: {sets.Count(s => !s.DeletePending)} live, {sets.Count(s => s.DeletePending)} pending delete; scores total {r.All<ScoreInfo>().Count()}, without a map {r.All<ScoreInfo>().ToArray().Count(s => s.BeatmapInfo == null)}; files stored {r.All<osu.Game.Models.RealmFile>().Count()}");
    foreach (var s in sets) {
      Console.WriteLine($"   SET {S(s.ID.ToString())} online={s.OnlineID} {(s.DeletePending ? "PENDING-DELETE" : "live")} status={s.Status} upToDate={s.AllBeatmapsUpToDate} hash={S(s.Hash)} added={(s.DateAdded.Year == 2025 ? "2025(old)" : "now")} files={JsonSerializer.Serialize(s.Files.Select(f => f.Filename), new JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping })}");
      foreach (var b in s.Beatmaps) Console.WriteLine($"     [{b.DifficultyName}] online={b.OnlineID} status={b.Status} md5={S(b.MD5Hash)} matchesOnline={b.MatchesOnlineVersion} scores={b.Scores.Count()} mode={b.Ruleset.ShortName} keys={b.Difficulty.CircleSize} objects={b.TotalObjectCount} title={b.Metadata.TitleUnicode} audio={(s.GetPathForFile(b.Metadata.AudioFile) != null ? "found" : "MISSING " + b.Metadata.AudioFile)} bg={(s.GetPathForFile(b.Metadata.BackgroundFile) != null ? "found" : "MISSING " + b.Metadata.BackgroundFile)} offset={b.UserSettings.Offset} lastPlayed={(b.LastPlayed == null ? "-" : "kept")}");
    }
    foreach (var c in r.All<BeatmapCollection>()) { var live = r.All<BeatmapInfo>().ToArray().Where(b => !b.BeatmapSet!.DeletePending).Select(b => b.MD5Hash).ToHashSet(); Console.WriteLine($"   COLLECTION {c.Name}: {c.BeatmapMD5Hashes.Count} entries, {c.BeatmapMD5Hashes.Count(live.Contains)} point at a live map"); }
  }
}
