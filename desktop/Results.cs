using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Web.Script.Serialization;

public partial class Dashboard {
    readonly List<string> browsers=new List<string>();
    readonly List<string> widths=new List<string>();
    readonly HashSet<string> affected=new HashSet<string>();
    Issue first;
    int row;
    Grid Matrix { get { return Control<Grid>("Tiles"); } }
    static TextBlock Text(string text,bool bold=false) {
        return new TextBlock{Text=text,VerticalAlignment=VerticalAlignment.Center,TextTrimming=TextTrimming.CharacterEllipsis,FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal};
    }
    static StackPanel Browser(string name) {
        var panel=new StackPanel{Orientation=Orientation.Horizontal};
        string title=name=="webkit"?"WebKit":name=="firefox"?"Firefox":"Chromium";
        var icon=new Border{Width=16,Height=16,CornerRadius=new CornerRadius(8),Margin=new Thickness(0,0,9,0),
            Background=new LinearGradientBrush((Color)ColorConverter.ConvertFromString(name=="firefox"?"#FFAE12":name=="webkit"?"#35DEFD":"#01AE79"),
            (Color)ColorConverter.ConvertFromString(name=="firefox"?"#CD1C72":name=="webkit"?"#1859DA":"#1D63DA"),65)};
        var mark=Text(name=="webkit"?"↗":name=="firefox"?"◔":"◉",true);
        mark.Foreground=Brushes.White; mark.FontSize=12; mark.HorizontalAlignment=HorizontalAlignment.Center;
        icon.Child=mark; panel.Children.Add(icon); panel.Children.Add(Text(title,true));
        return panel;
    }
    void Cell(int r,int c,UIElement element,string background) {
        var box=new Border{Background=Brush(background),Child=element,Padding=new Thickness(7,3,7,3),BorderBrush=Brush("#DCE5EF"),BorderThickness=new Thickness(0,0,0,1)};
        Grid.SetRow(box,r); Grid.SetColumn(box,c);
        Matrix.Children.Add(box);
    }
    void Header() {
        Matrix.Children.Clear(); Matrix.RowDefinitions.Clear(); Matrix.ColumnDefinitions.Clear();
        widths.Clear(); browsers.Clear(); row=0;
        Matrix.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(122)});
        AddRow(); Cell(0,0,Text("Browser",true),"#E6EDF5");
    }
    void AddRow() { Matrix.RowDefinitions.Add(new RowDefinition{Height=new GridLength(33)}); }
    void EngineRow(string name) {
        AddRow(); browsers.Add(name); row=browsers.Count;
        Cell(row,0,Browser(name),"#FAFCFE");
    }
    int Column(string width) {
        if(!widths.Contains(width)) {
            widths.Add(width);
            Matrix.ColumnDefinitions.Add(new ColumnDefinition{MinWidth=64});
            var title=Text(width=="Auto"?"Plan":width+" px",true); title.HorizontalAlignment=HorizontalAlignment.Center;
            Cell(0,widths.Count,title,"#E6EDF5");
        }
        return widths.IndexOf(width)+1;
    }
    void Sample(string width,bool bad,bool clear,string tooltip) {
        if(row==0) EngineRow(engine);
        int c=Column(width);
        var icon=Text(bad?"⊘":clear?"✓":"⚠",true);
        icon.FontSize=18; icon.HorizontalAlignment=HorizontalAlignment.Center;
        icon.Foreground=Brush(bad?"#B02135":clear?"#00794E":"#B45F00");
        var box=new Border{Child=icon,CornerRadius=new CornerRadius(5),Margin=new Thickness(4,2,4,2),Background=Brush(bad?"#FFE0E4":clear?"#D5F7ED":"#FFEACE"),ToolTip=tooltip,Tag="sample"};
        Grid.SetRow(box,row); Grid.SetColumn(box,c); Matrix.Children.Add(box);
        Metrics();
    }
    void Metrics() {
        var panel=Control<UniformGrid>("Metrics"); panel.Children.Clear();
        Label("Summary").Visibility=Visibility.Collapsed;
        int[] values={count,count-issues-errors,issues,errors};
        string[] labels={" samples"," clear"," with findings"," incomplete"};
        string[] icons={"◈","✓","⚠","⊖"};
        for(int i=0;i<4;i++) {
            bool warn=(i==2||i==3)&&values[i]>0;
            var t=Text(icons[i]+"   "+values[i]+labels[i],true);
            t.FontSize=16;
            panel.Children.Add(new Border{Child=new Viewbox{Child=t,StretchDirection=StretchDirection.DownOnly},CornerRadius=new CornerRadius(7),BorderThickness=new Thickness(1),
                Margin=new Thickness(0,0,6,0),Padding=new Thickness(6,7,6,7),Height=47,
                Background=Brush(warn?"#FFF4E1":"#F8FAFE"),BorderBrush=Brush(warn?"#FFD79E":"#D4DFEC")});
        }
    }
    void Message(string title,string detail,string color,string glyph,string ink) {
        Label("Finding").Text=title; Label("Detail").Text=detail;
        Control<Border>("Callout").Background=Brush(color);
        Label("Mark").Text=glyph; Label("Mark").Foreground=Brush(ink);
    }
    void Preview() {
        if(Label("Status").Text!="Ready to scan") return;
        Header();
        int selected=Control<ComboBox>("Engine").SelectedIndex;
        string[] names={"chromium","firefox","webkit"};
        var parts=Value("Widths").Split(',').Select(x=>x.Trim()).Distinct().Take(80).ToArray();
        foreach(var part in parts) {
            int n;
            if(Int32.TryParse(part,out n) && n>=240 && n<=2560) Column(n.ToString());
        }
        if(widths.Count==0) Column("Auto");
        for(int i=0;i<3;i++) {
            if(selected!=3 && selected!=i) continue;
            EngineRow(names[i]);
            for(int c=1;c<=widths.Count;c++) {
                var mark=Text("—"); mark.HorizontalAlignment=HorizontalAlignment.Center;
                Cell(row,c,mark,"#F6F9FD");
            }
        }
    }
    void Ready() {
        ResetCounts();
        Label("Status").Text="Ready to scan";
        Label("Summary").Text="Choose a local page or try the checkout demo. Use disposable test data.";
        Message("Ready to scan","Run a scan to check interactions across browser widths.","#EDF6FA","\uE768","#008465");
        Field("Log").Text="Waiting for the first scan.";
        SetReport(null);
        Preview();
        Field("Target").Focus(); Field("Target").SelectAll();
    }
    public class Issue {public string title,selector,blocker,rule,diagnosis,suggestion; public int[] widths;}
    void InspectReport() {
        try {
            var path=Path.Combine(Path.GetDirectoryName(latest),"report.json");
            var js=new JavaScriptSerializer{MaxJsonLength=32*1024*1024};
            var report=js.Deserialize<Report>(File.ReadAllText(path));
            foreach(var item in report.issues) {
                if(first==null) first=item;
                if(item.rule==first.rule && item.selector==first.selector && item.blocker==first.blocker && item.widths.SequenceEqual(first.widths)) affected.Add(report.engine);
            }
            if(first!=null) {
                Button("Explain").Visibility=Visibility.Visible;
                var desc=first.selector+(String.IsNullOrEmpty(first.blocker)?"":" behind "+first.blocker);
                var sizes=String.Join(", ",first.widths.Take(4))+(first.widths.Length>4?"…":"");
                Message("⚠   "+first.title,TruncateDetail(desc)+"   ·   "+sizes+" px   ·   "+affected.Count+(affected.Count==1?" browser":" browsers"),"#FFF3DE","\uE7BA","#D87B00");
            }
        } catch(Exception) { if(issues>0 && first==null) Message("Findings detected","See the report for details.","#FFF3DE","\uE7BA","#D87B00"); }
    }
    static string TruncateDetail(string s) {return s.Length>66?s.Substring(0,63)+"…":s;}
    void Result() {
        if(errors>0) Message("Incomplete","Review sample errors in scan activity.","#FFE7E8","\uE7BA","#B02135");
        else if(issues==0 && count>0) Message("✓   All samples clear","No findings in the sampled states.","#DDF8EF","\uE73E","#008465");
    }
    void Preferences() {
        var panel=new StackPanel{Margin=new Thickness(22)};
        var popup=new Window{Owner=Window,WindowStartupLocation=WindowStartupLocation.CenterOwner,Title="Scan settings",SizeToContent=SizeToContent.WidthAndHeight,ResizeMode=ResizeMode.NoResize,Content=panel,Background=Brush("#F3F7FC"),Foreground=Brush("#091B39"),FontSize=15};
        var controls=new Dictionary<string,CheckBox>();
        foreach(var key in new[]{"Discover","Shots","Dark"}) {
            var option=new CheckBox{Foreground=Brush("#091B39"),Content=Control<CheckBox>(key).Content,IsChecked=Checked(key),Margin=new Thickness(5,8,28,8)};
            controls[key]=option; panel.Children.Add(option);
        }
        var apply=new Button{Content="Apply to this session",IsDefault=true,Padding=new Thickness(14,7,14,7),Margin=new Thickness(0,12,0,0)};
        apply.Click+=delegate { popup.DialogResult=true; }; panel.Children.Add(apply);
        if(popup.ShowDialog()==true) foreach(var pair in controls) Control<CheckBox>(pair.Key).IsChecked=pair.Value.IsChecked;
    }
    Button HistoryRow(Report r,string file) {
        var cells=new UniformGrid{Rows=1};
        cells.Children.Add(Browser(r.engine));
        cells.Children.Add(Text(r.@fixed?"Corrected checkout":r.target));
        var result=Text((r.status=="clear"?"✓   ":"⚠   ")+r.samples.Length+(r.samples.Length==1?" width":" widths")+"  /  "+(r.status=="issues"?r.issues.Length+(r.issues.Length==1?" issue":" issues"):r.status));
        result.Foreground=Brush(r.status=="clear"?"#007458":"#934D00"); cells.Children.Add(result);
        return new Button{Background=Brush("#F7FAFD"),Margin=new Thickness(0,0,0,1),Padding=new Thickness(14,6,10,6),HorizontalContentAlignment=HorizontalAlignment.Stretch,
            ToolTip=r.target+"  •  "+File.GetLastWriteTime(file),Content=cells};
    }
}
