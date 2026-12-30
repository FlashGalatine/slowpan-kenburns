using System;
using System.Collections.Generic;
using System.Text;

public class Probe
{
    public readonly Dictionary<string, string> Globals = new Dictionary<string, string>();
    public readonly Dictionary<string, string> Arguments = new Dictionary<string, string>();
    public readonly List<string> Warnings = new List<string>();
    public string Broadcast = "";
    public string Requested = "";
    public string SelectionAtPush = "";

    public bool TryGetArg(string key, out string value) { return Arguments.TryGetValue(key, out value); }
    public T GetGlobalVar<T>(string key, bool persisted)
    {
        string value;
        return persisted && Globals.TryGetValue(key, out value) ? (T)(object)value : default(T);
    }
    public void SetGlobalVar(string key, string value, bool persisted)
    {
        if (persisted) Globals[key] = value;
    }
    public bool RunAction(string name, bool runImmediately = true)
    {
        if (!runImmediately) throw new Exception("Switch must run in the current queue");
        Requested = name;
        SelectionAtPush = GetGlobalVar<string>("kenburns.collection", true);
        return new CPHInline { CPH = this }.Execute();
    }
    public void LogInfo(string text) {}
    public void LogWarn(string text) { Warnings.Add(text); }
    public void WebsocketBroadcastJson(string text) { Broadcast = text; }

    private static string Encode(string text)
    {
        return Convert.ToBase64String(Encoding.UTF8.GetBytes(text ?? ""));
    }
    public static void Main(string[] args)
    {
        System.Threading.Thread.CurrentThread.CurrentCulture = new System.Globalization.CultureInfo("fr-FR");
        var probe = new Probe();
        for (int i = 1; i < args.Length; i += 3)
        {
            var store = args[i] == "global" ? probe.Globals : probe.Arguments;
            store[args[i + 1]] = args[i + 2];
        }
        bool ok = args[0] == "switch"
            ? new Switch { CPH = probe }.Execute()
            : new CPHInline { CPH = probe }.Execute();
        Console.WriteLine(String.Join("|", new string[] {
            ok ? "ok" : "failed", Encode(probe.Requested), Encode(probe.SelectionAtPush),
            Encode(String.Join("\n", probe.Warnings.ToArray())), Encode(probe.Broadcast)
        }));
    }
}
