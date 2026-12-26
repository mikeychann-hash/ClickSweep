using System;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Threading;
class Smoke {
    static Dashboard d;
    static T Get<T>(string name) where T:FrameworkElement {return d.Control<T>(name);}
    static void Click(string name) {Get<Button>(name).RaiseEvent(new RoutedEventArgs(Button.ClickEvent));}
    static void Check(bool ok,string message) {if(!ok) throw new Exception(message+"\n"+Get<TextBox>("Log").Text);}
    static void Until(Func<bool> test) {
        var limit=DateTime.UtcNow.AddMinutes(3);
        do {
            d.Window.Dispatcher.Invoke(DispatcherPriority.Background,new Action(()=>{}));
            System.Threading.Thread.Sleep(40);
            Check(DateTime.UtcNow<limit,"Timed out");
        } while(!test());
    }
    static void Run(string expected,int samples) {
        Click("Run");
        Until(()=>Get<StackPanel>("Settings").IsEnabled);
        Check(Get<TextBlock>("Status").Text==expected,"Unexpected status "+Get<TextBlock>("Status").Text);
        Check(Get<Grid>("Tiles").Children.OfType<Border>().Count(x=>(string)x.Tag=="sample")==samples,"Sample count");
        Check(Get<Button>("Open").IsEnabled==(samples>0),"Report availability");
        Console.WriteLine(expected+" / "+Get<TextBlock>("Summary").Text);
    }
    static void Capture(string name) {
        string folder=Environment.GetEnvironmentVariable("CLICKSWEEP_IMAGES");
        if(String.IsNullOrEmpty(folder)) return;
        d.Window.UpdateLayout();
        var bitmap=new System.Windows.Media.Imaging.RenderTargetBitmap((int)d.Window.ActualWidth,(int)d.Window.ActualHeight,96,96,System.Windows.Media.PixelFormats.Pbgra32);
        bitmap.Render(d.Window);
        var png=new System.Windows.Media.Imaging.PngBitmapEncoder();
        png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bitmap));
        using(var file=File.Create(Path.Combine(folder,name+".png"))) png.Save(file);
    }
    [STAThread] static int Main() {
        var app=new Application();
        string output=Path.Combine(Path.GetTempPath(),"ClickSweep desktop "+Guid.NewGuid());
        try {
            d=new Dashboard(output);
            if(!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("CLICKSWEEP_IMAGES"))) { d.Window.Height=884; d.Window.Width=1390; }
            d.Window.Show();
            Get<ComboBox>("Engine").SelectedIndex=3;
            Until(()=>d.Window.IsLoaded);
            var config=output+".json";
            try {
                d.ProjectFile(config,true);
                d.Preset(1);
                Check(Get<TextBox>("HeightPx").Text=="844","Phone height");
                d.ProjectFile(config,false);
                Check(Get<TextBox>("Widths").Text=="807,812,817" && Get<TextBox>("HeightPx").Text=="840","Project restore");
            } finally { File.Delete(config); }
            Capture("01 - Windows - New scan");
            Run("Findings detected",9);
            Until(()=>Get<StackPanel>("Recent").Children.Count==3);
            Check(Get<TextBlock>("Detail").Text.Contains("3 browsers"),"Grouped finding missing");
            Capture("02 - Windows - Findings");
            Check(Get<TextBlock>("Summary").Text.Contains("3 with findings"),"Finding count");
            Check(Get<Button>("Explain").Visibility==Visibility.Visible,"Diagnosis missing");
            Click("Theme");
            Check(Get<Button>("Theme").Content.ToString().Contains("Light"),"Dashboard theme failed");
            Check(Get<CheckBox>("Dark").IsChecked==false,"Theme affected tested page");
            Until(()=>true);
            Capture("08 - Windows - Dark theme");
            Click("Theme");
            foreach(var format in new[]{"pdf","csv"}) {
                string dest=Path.Combine(output,"Findings."+format);
                d.ExportFile(Path.Combine(output,"index.html"),format,dest);
                Check(new FileInfo(dest).Length>100,"Missing "+format);
            }
            Console.WriteLine("Projects, presets, theme and exports passed");
            if(Environment.GetEnvironmentVariable("CLICKSWEEP_PREVIEW")=="1") {
                var bitmap=new System.Windows.Media.Imaging.RenderTargetBitmap((int)d.Window.ActualWidth,(int)d.Window.ActualHeight,96,96,System.Windows.Media.PixelFormats.Pbgra32);
                bitmap.Render(d.Window);
                var png=new System.Windows.Media.Imaging.PngBitmapEncoder();
                png.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(bitmap));
                using(var file=File.Create("desktop/preview.png")) png.Save(file);
            }
            Get<CheckBox>("Fixed").IsChecked=true;
            Run("All samples clear",9);
            Until(()=>Get<StackPanel>("Recent").Children.Count==6);
            Capture("03 - Windows - Corrected");
            Check(Get<Button>("History").IsEnabled,"History unavailable");
            Check(Get<TextBox>("Log").Text.Split(new[]{"1 resolved"},StringSplitOptions.None).Length==4,"Missing comparisons");
            Get<TextBox>("Widths").Text="12";
            Run("Incomplete",0);
            string source=output+" test page.html";
            try {
                File.WriteAllText(source,"<button>Test</button>");
                Get<TextBox>("Target").Text=source;
                Get<TextBox>("Watch").Text=source;
                Get<TextBox>("Widths").Text="812";
                Get<ComboBox>("Engine").SelectedIndex=0;
                Get<CheckBox>("Shots").IsChecked=false;
                Click("Run");
                Until(()=>Get<StackPanel>("Recent").Children.Count==7);
                File.AppendAllText(source,"<button></button>");
                Until(()=>Get<StackPanel>("Recent").Children.Count==8);
                Check(Get<TextBlock>("Summary").Text.Contains("1 with findings"),"Watch missed change");
                Click("Run");
                Until(()=>Get<StackPanel>("Settings").IsEnabled);
                Check(Get<TextBlock>("Status").Text=="Stopped","Stop failed");
                Console.WriteLine("Watch, rescan and stop passed");
            } finally {File.Delete(source);}
            Console.WriteLine("PASS");
            return 0;
        } catch(Exception e) { Console.Error.WriteLine(e); return 1; }
        finally {if(d!=null)d.Window.Close(); if(Directory.Exists(output))Directory.Delete(output,true);}
    }
}
