using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Windows.Media;
using Microsoft.Win32;

public partial class Dashboard {
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly string output;
    public Window Window;
    Process active;
    bool stopping, closing;
    int generation, count, issues, errors;
    string latest, engine;
    public T Control<T>(string name) where T:FrameworkElement { return (T)Window.FindName(name); }
    Button Button(string name) { return Control<Button>(name); }
    TextBlock Label(string name) { return Control<TextBlock>(name); }
    TextBox Field(string name) { return Control<TextBox>(name); }
    string Value(string name) { return Field(name).Text.Trim(); }
    bool Checked(string name) { return Control<CheckBox>(name).IsChecked == true; }
    void Bind(string name, Action action) {
        Button(name).Click += delegate { try { action(); } catch(Exception ex) { Alert(ex.Message); } };
    }
    void Alert(string message) { MessageBox.Show(Window,message,"ClickSweep",MessageBoxButton.OK,MessageBoxImage.Information); }
    [STAThread] public static void Main() {
        try {
            var app=new Application();
            var dashboard=new Dashboard(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"reports","desktop"));
            app.Run(dashboard.Window);
            dashboard.ApplyUpdate();
        }
        catch(Exception e) { MessageBox.Show(e.GetBaseException().Message,"ClickSweep"); }
    }
    public Dashboard(string folder) {
        output=folder;
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Main.xaml"))
            Window=(Window)XamlReader.Load(stream);
        Window.Height=Math.Min(Window.Height,SystemParameters.WorkArea.Height);
        Window.Width=Math.Min(Window.Width,SystemParameters.WorkArea.Width);
        SetupTools();
        SetupUpdates();
        Bind("New",Ready);
        Bind("Preferences",Preferences);
        Field("Widths").TextChanged+=delegate { Preview(); };
        Control<ComboBox>("Engine").SelectionChanged+=delegate { Preview(); };
        Ready();
        Bind("Demo",delegate {
            Field("HeightPx").Text="840"; Field("Target").Text="demo"; Field("Widths").Text="807,812,817";
            Field("Flow").Clear(); Field("Watch").Clear();
            foreach(string key in new[]{"Fixed","Explore","Discover","Dark"}) Control<CheckBox>(key).IsChecked=false;
        });
        Field("Target").TextChanged += delegate { DemoMode(); };
        DemoMode();
        Bind("Browse",()=>Pick("Target","HTML pages|*.html;*.htm"));
        Bind("Pick",()=>Pick("Flow","Workflows|*.json"));
        Bind("WatchFile",()=>Pick("Watch","All files|*.*"));
        Bind("Record",Record);
        Bind("Run",delegate { if(active!=null) Stop(); else Scan(); });
        Bind("Open",()=>Open(latest));
        Bind("History",()=>Open(Path.Combine(output,"history.html")));
        Window.Closing += (s,e)=> { if(active!=null) { e.Cancel=true; closing=true; Stop(); } };
        Window.Dispatcher.BeginInvoke(new Action(Refresh));
    }
    void DemoMode() {
        bool demo=Value("Target")=="demo";
        Control<CheckBox>("Fixed").Visibility=demo?Visibility.Visible:Visibility.Collapsed;
        Button("Record").IsEnabled=!demo;
        Control<CheckBox>("Explore").IsEnabled=!demo;
        if(demo) Control<CheckBox>("Explore").IsChecked=false;
    }
    void Pick(string key,string filter) {
        var dialog=new OpenFileDialog{Filter=filter};
        if(dialog.ShowDialog(Window)==true) Field(key).Text=dialog.FileName;
    }
    void Open(string path) {
        if(!File.Exists(path)) { Alert("This report is no longer available."); Refresh(); return; }
        Process.Start(new ProcessStartInfo(path){UseShellExecute=true});
    }
    void Record() {
        if(Value("Target")=="") { Alert("Choose a local page first."); return; }
        var save=new SaveFileDialog{Filter="Workflow|*.json",DefaultExt=".json",FileName="workflow.json"};
        if(save.ShowDialog(Window)!=true) return;
        if(File.Exists(save.FileName)) { Alert("Choose a new filename for the recording."); return; }
        Start(new[]{"record","--out",save.FileName,"--",Value("Target")},save.FileName);
    }
    void Scan() {
        string target=Value("Target"), widths=Value("Widths"), flow=Value("Flow"), watch=Value("Watch");
        if(target=="") { Alert("Enter a local URL or HTML path."); return; }
        bool explore=Checked("Explore");
        if(explore && (flow!="" || watch!="")) { Alert("Clear the workflow and watch fields before exploring."); return; }
        if((flow!="" || explore) && MessageBox.Show(Window,
            "Actions can change application data at every width and in every selected browser."+
            (watch==""?"":" The workflow will repeat after every save.")+" Continue with disposable data?",
            "Confirm interaction testing",MessageBoxButton.YesNo,MessageBoxImage.Warning,MessageBoxResult.No)!=MessageBoxResult.Yes) return;
        var args=new List<string>{"--height",Value("HeightPx"),"--out",output,"--browser",new[]{"chromium","firefox","webkit","all"}[Control<ComboBox>("Engine").SelectedIndex]};
        if(widths!="") args.AddRange(new[]{widths.Contains(":")?"--range":"--widths",widths});
        if(target=="demo" && Checked("Fixed")) args.Add("--fixed");
        if(Checked("Dark")) args.Add("--dark");
        if(Checked("Discover")) args.Add("--discover");
        if(!Checked("Shots")) args.Add("--no-shots");
        if(explore) args.Add("--explore");
        if(flow!="") args.AddRange(new[]{"--flow",flow});
        if(watch!="") {
            args.AddRange(new[]{"--watch",watch});
            if(flow!="") args.Add("--repeat-flow");
        }
        args.AddRange(new[]{"--",target});
        Start(args,null);
    }
    static string Quote(string arg) {
        if(arg.IndexOfAny(new[]{'"','\r','\n','\0'})>=0 || arg=="--help" || arg=="-h") throw new ArgumentException("Invalid input.");
        return "\""+arg+new string('\\',arg.Length-arg.TrimEnd('\\').Length)+"\"";
    }
    void Start(IEnumerable<string> args,string recording) {
        var info=new ProcessStartInfo(NodePath,"dist/cli.js "+String.Join(" ",args.Select(Quote))) {
            WorkingDirectory=root, UseShellExecute=false, CreateNoWindow=true,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        var p=new Process{StartInfo=info};
        p.OutputDataReceived+=Receive;
        p.ErrorDataReceived+=Receive;
        p.Start();
        active=p; stopping=false;
        Control<StackPanel>("Settings").IsEnabled=false;
        Button("Projects").IsEnabled=Button("New").IsEnabled=Button("Preferences").IsEnabled=false;
        Button("Run").Content="Stop";
        SetReport(null);
        Field("Log").Clear();
        ResetCounts();
        Label("Status").Text=recording!=null?"Recording":Value("Watch")!=""?"Watching":"Scanning";
        Label("Summary").Text=recording!=null?"Press Start in Chromium, then Finish to save.":"Starting the browser…";
        p.BeginOutputReadLine(); p.BeginErrorReadLine();
        Task.Run(()=> {
            p.WaitForExit();
            Window.Dispatcher.BeginInvoke(new Action(()=>Finish(p,recording)));
        });
    }
    void Stop() {
        if(active.HasExited) return;
        try { active.Kill(); stopping=true; } catch(InvalidOperationException) {}
    }
    void ResetCounts() {
        count=issues=errors=0;
        Button("Explain").Visibility=Visibility.Collapsed;
        Header(); first=null; affected.Clear();
        Label("Summary").Visibility=Visibility.Visible;
        Control<System.Windows.Controls.Primitives.UniformGrid>("Metrics").Children.Clear();
        Message("Waiting for results","Follow progress in scan activity.","#EDF6FA","\uE768","#008465");
    }
    void Receive(object sender,DataReceivedEventArgs e) {
        if(String.IsNullOrWhiteSpace(e.Data)) return;
        Window.Dispatcher.BeginInvoke(new Action(()=> {
            if(sender!=active) return;
            string line=e.Data.Trim();
            var log=Field("Log");
            if(log.Text.Length>64000) log.Text=log.Text.Substring(32000);
            var header=Regex.Match(line,@"^ClickSweep 0\..*   /   (chromium|firefox|webkit)   /   ");
            if(header.Success) engine=header.Groups[1].Value;
            if(!line.StartsWith("Report   ") && !line.StartsWith("Scan history   ")) {
                log.AppendText(DateTime.Now.ToString("[HH:mm:ss]   ")+line+"\n"); log.ScrollToEnd();
            }
            if(line.StartsWith("ClickSweep 0.") && Value("Watch")!="" && Label("Status").Text=="Watching") {
                ResetCounts(); Label("Status").Text="Scanning";
            }
            if(header.Success) EngineRow(engine);
            var match=Regex.Match(line,@"^(\d+) px\s+(clear|INCOMPLETE|\d+ finding)");
            if(match.Success) {
                count++;
                bool bad=match.Groups[2].Value=="INCOMPLETE", clear=match.Groups[2].Value=="clear";
                if(bad) errors++; else if(!clear) issues++;
                Sample(match.Groups[1].Value,bad,clear,line);
                Label("Summary").Text=count+" samples   /   "+(count-issues-errors)+" clear   /   "+issues+" with findings   /   "+errors+" incomplete";
            }
            if(line.StartsWith("Report   ")) {
                latest=line.Substring("Report   ".Length).Trim();
                SetReport(latest);
                InspectReport();
            }
            if(line.StartsWith("Scan history   ")) {
                Result();
                if(Value("Watch")!="") Label("Status").Text="Watching";
                Refresh();
            }
        }));
    }

    void Finish(Process p,string recording) {
        int code=p.ExitCode; active=null; p.Dispose(); if(closing) { Window.Close(); return; }
        Control<StackPanel>("Settings").IsEnabled=true;
        Button("Projects").IsEnabled=Button("New").IsEnabled=Button("Preferences").IsEnabled=true;
        Button("Run").Content="▷   Run scan";
        if(stopping || code>1 || code<0 || count==0 && recording==null) {
            Message(stopping?"Stopped":"Incomplete","See scan activity for details.","#FFF3DE","\uE7BA","#D87B00");
            Label("Status").Text=stopping?"Stopped":"Incomplete";
            Label("Summary").Text=stopping?"Stopped by user. Completed reports are still available.":"Check the activity below for details.";
        } else if(recording!=null) {
            bool saved=File.Exists(recording);
            Message(saved?"Workflow saved":"Canceled",saved?"Review the JSON before replay.":"No file saved.","#EDF6FA","\uE768","#008465");
            if(saved) Field("Flow").Text=recording;
            Label("Status").Text=saved?"Workflow saved":"Recording canceled";
            Label("Summary").Text=saved?"Review the JSON before replaying.":"No new workflow saved.";
        } else Label("Status").Text=issues>0 || code==1?"Findings detected":"All samples clear";
        Refresh();
    }
    public class Report { public string engine,target,status; public bool @fixed; public Issue[] issues; public object[] samples; }
    async void Refresh() {
        int id=++generation;
        Button("History").IsEnabled=File.Exists(Path.Combine(output,"history.html"));
        var rows=await Task.Run(()=> {
            var list=new List<Tuple<string,Report>>();
            try {
                if(!Directory.Exists(output)) return list;
                var json=new JavaScriptSerializer{MaxJsonLength=32*1024*1024};
                foreach(var dir in Directory.GetDirectories(output,"run-*").Concat(new[]{output}).OrderByDescending(d=>File.GetLastWriteTimeUtc(Path.Combine(d,"report.json"))).Take(12)) {
                    try {
                        var file=new FileInfo(Path.Combine(dir,"report.json"));
                        if(!file.Exists || file.Length>json.MaxJsonLength) continue;
                        var r=json.Deserialize<Report>(File.ReadAllText(file.FullName));
                        if(r!=null && r.samples!=null && r.issues!=null) list.Add(Tuple.Create(Path.Combine(dir,"index.html"),r));
                    } catch(Exception) { continue; }
                }
            } catch(IOException) {} catch(UnauthorizedAccessException) {}
            return list;
        });
        if(id!=generation) return;
        var panel=Control<StackPanel>("Recent");
        panel.Children.Clear();
        Label("Empty").Visibility=rows.Count==0?Visibility.Visible:Visibility.Collapsed;
        foreach(var row in rows) {
            var r=row.Item2;
            var b=HistoryRow(r,row.Item1);
            b.Click+=delegate { try { SetReport(row.Item1); Open(row.Item1); } catch(Exception ex) { Alert(ex.Message); } };
            panel.Children.Add(b);
        }
    }
    static string Truncate(string value) { return value!=null && value.Length>22?value.Substring(0,19)+"…":value; }
}
