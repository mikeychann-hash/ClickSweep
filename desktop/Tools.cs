using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Microsoft.Win32;

public partial class Dashboard {
    bool night;
    readonly Dictionary<string,SolidColorBrush> colors=new Dictionary<string,SolidColorBrush>();
    readonly Dictionary<string,string> palette=new Dictionary<string,string> {
        {"091B39","EAF2FF"},{"203D61","DAE9FC"},{"435876","B3C5DF"},{"516581","B9CCE3"},
        {"F2F5FA","0B1423"},{"FFFFFF","142337"},{"FAFCFE","0E1B2D"},{"EDF4FB","101F33"},
        {"E9EFF7","263C56"},{"E6EDF5","24384F"},{"F6F9FD","192B42"},{"F7FAFD","192C45"},
        {"122A40","081322"},{"F8FAFE","1A3049"},{"EDF6FA","1D344C"},{"F3F7FC","132236"},
        {"D4F4EB","16493F"},{"074D40","B4F8E7"},{"00815F","5EE3BA"},{"028465","66EFC6"},
        {"C9D7E8","324960"},{"CADAEA","294259"},{"CCDAE9","415874"},{"DCE5EF","324960"},
        {"B6C9DE","354A65"},{"BAC9DB","45607A"},{"D4DFEC","374E68"},{"FFD79E","79552B"},
        {"FFF4E1","4B341E"},{"FFF3DE","473320"},{"FFEACE","553716"},{"B45F00","FFC259"},
        {"D5F7ED","104739"},{"DDF8EF","124336"},{"00794E","63EAC1"},{"007458","6AE6BB"},
        {"934D00","FFC46D"},{"B02135","FF8094"},{"FFE0E4","54233B"},{"FFE7E8","4D2138"},
        {"008465","52E3BE"},{"D87B00","FFBD4D"}
    };
    SolidColorBrush Brush(string hex) {
        var key=hex.Substring(1);
        if(!colors.ContainsKey(key)) colors[key]=new SolidColorBrush((Color)ColorConverter.ConvertFromString(hex));
        return colors[key];
    }
    void Theme(bool dark) {
        night=dark;
        foreach(var pair in palette) {
            var brush=Brush("#"+pair.Key);
            if(brush.IsFrozen) colors[pair.Key]=brush=new SolidColorBrush();
            brush.Color=(Color)ColorConverter.ConvertFromString("#"+(night?pair.Value:pair.Key));
            Window.Resources["Ink"+pair.Key]=brush.Clone();
        }
        Button("Theme").Content=night?"☀  Light theme":"◐  Dark theme";
    }
    void Menu(string control,string[] labels,Action<int> action) {
        var menu=new ContextMenu{PlacementTarget=Button(control),Placement=PlacementMode.Bottom};
        for(int i=0;i<labels.Length;i++) {
            int index=i;
            var entry=new MenuItem{Header=labels[i],Padding=new Thickness(10,6,12,6)};
            entry.Click+=delegate {try {action(index);} catch(Exception ex){Alert(ex.Message);}};
            menu.Items.Add(entry);
        }
        menu.IsOpen=true;
    }
    void SetupTools() {
        Theme(false);
        Bind("Theme",()=>Theme(!night));
        Bind("Projects",()=>Menu("Projects",new[]{"Open project…","Save project as…"},ProjectDialog));
        Bind("Preset",()=>Menu("Preset",new[]{"Compact phone    360 × 800","Phone    390 × 844","Tablet    768 × 1024","Landscape tablet    1024 × 768","Laptop    1366 × 768","Default widths"},Preset));
        Bind("Export",()=>Menu("Export",new[]{"PDF report…","CSV data…"},ExportDialog));
        Bind("Explain",delegate {
            if(first==null) return;
            Alert(first.title+"   /   "+first.selector+"\n\nLikely cause at "+first.widths[0]+" px\n"+first.diagnosis+
                  "\n\nSuggested fix\n"+first.suggestion+"\n\nOpen the corresponding browser report to inspect the element at each width.");
        });
    }
    public void Preset(int index) {
        Field("Widths").Text=new[]{"360","390","768","1024","1366",""}[index];
        Field("HeightPx").Text=new[]{"800","844","1024","768","768","840"}[index];
        Ready();
    }
    void SetReport(string file) {
        latest=file;
        Button("Export").IsEnabled=Button("Open").IsEnabled=File.Exists(file);
        Button("Export").ToolTip=file==null?"Run a scan or select a recent report":Path.GetDirectoryName(file);
    }
    string NodeTool(string tool,string[] arguments,string input) {
        var info=new ProcessStartInfo(NodePath,"dist/"+tool+".js "+String.Join(" ",Array.ConvertAll(arguments,Quote))) {
            WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        using(var process=Process.Start(info)) {
            var text=process.StandardOutput.ReadToEndAsync();
            var error=process.StandardError.ReadToEndAsync();
            if(input!=null) {
                var bytes=Encoding.UTF8.GetBytes(input);
                process.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
            }
            process.StandardInput.Close();
            if(!process.WaitForExit(60000)) {process.Kill();throw new IOException("Operation timed out.");}
            if(process.ExitCode!=0) throw new IOException(error.Result.Trim());
            return text.Result;
        }
    }
    public void ExportFile(string report,string format,string destination) {
        NodeTool("export",new[]{Path.GetDirectoryName(report),format,destination},null);
    }
    async void ExportDialog(int index) {
        var report=latest;
        string ext=index==0?"pdf":"csv";
        var dialog=new SaveFileDialog{Filter=ext.ToUpperInvariant()+"|*."+ext,FileName="ClickSweep-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"."+ext};
        if(dialog.ShowDialog(Window)!=true) return;
        var path=dialog.FileName;
        try {
            await Task.Run(()=>ExportFile(report,ext,path));
            if(Window.IsVisible) Alert("Report saved to "+path);
        } catch(Exception e) { if(Window.IsVisible) Alert(e.Message); }
    }
    public class Project {
        public int version,height;
        public string target,widths,browser,flow,watch;
        public bool explore,shots,discover,dark,@fixed;
    }
    public void ProjectFile(string file,bool save) {
        var js=new JavaScriptSerializer();
        string[] names={"chromium","firefox","webkit","all"};
        if(save) {
            int h;
            if(!int.TryParse(Value("HeightPx"),out h)) throw new ArgumentException("Enter a numeric height.");
            var state=new Project{version=1,height=h,target=Value("Target"),widths=Value("Widths"),
                browser=names[Control<ComboBox>("Engine").SelectedIndex],flow=Value("Flow"),watch=Value("Watch"),
                explore=Checked("Explore"),shots=Checked("Shots"),discover=Checked("Discover"),dark=Checked("Dark"),@fixed=Value("Target")=="demo"&&Checked("Fixed")};
            NodeTool("project",new[]{"save",file},js.Serialize(state));
        } else {
            var p=js.Deserialize<Project>(NodeTool("project",new[]{"open",file},null));
            Field("Target").Text=p.target; Field("Widths").Text=p.widths; Field("HeightPx").Text=p.height.ToString();
            Field("Flow").Text=p.flow; Field("Watch").Text=p.watch;
            Control<ComboBox>("Engine").SelectedIndex=Array.IndexOf(names,p.browser);
            Control<CheckBox>("Explore").IsChecked=p.explore;
            Control<CheckBox>("Shots").IsChecked=p.shots;
            Control<CheckBox>("Discover").IsChecked=p.discover;
            Control<CheckBox>("Dark").IsChecked=p.dark;
            Control<CheckBox>("Fixed").IsChecked=p.@fixed;
            Ready();
        }
        Window.Title="ClickSweep   /   "+Path.GetFileName(file);
    }
    void ProjectDialog(int index) {
        FileDialog dialog=index==0?(FileDialog)new OpenFileDialog():new SaveFileDialog{FileName="project.clicksweep.json"};
        dialog.Filter="ClickSweep project|*.json";
        if(dialog.ShowDialog(Window)==true) ProjectFile(dialog.FileName,index==1);
    }
}
