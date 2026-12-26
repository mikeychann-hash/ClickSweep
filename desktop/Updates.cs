using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;

public static class Releases {
    public sealed class Manifest {public string payload,signature;}
    public sealed class Release {public string product,version,sha256; public long size;}
    public static Uri Asset(string source,string name) {
        Uri address;
        if(!Uri.TryCreate(source.TrimEnd('/')+"/",UriKind.Absolute,out address) || address.Scheme!="https" ||
           address.UserInfo!="" || address.Query!="" || address.Fragment!="")
            throw new InvalidDataException("Use a trusted folder, HTTPS directory or public GitHub repository URL.");
        if(address.Host=="github.com") {
            var repo=System.Text.RegularExpressions.Regex.Match(address.AbsolutePath,@"^/([a-zA-Z0-9-]+)/([a-zA-Z0-9_.-]+?)(?:\.git)?/(?:releases/(?:latest/(?:download/)?)?)?$");
            if(!repo.Success || !address.IsDefaultPort) throw new InvalidDataException("Enter a public GitHub repository URL without a branch or tag.");
            address=new Uri("https://github.com/"+repo.Groups[1].Value+"/"+repo.Groups[2].Value+"/releases/latest/download/");
        }
        return new Uri(address,name);
    }
    public static Uri Redirect(Uri current,string location) {
        Uri next;
        if(current.Host!="github.com" || !current.IsDefaultPort || String.IsNullOrWhiteSpace(location) ||
           !Uri.TryCreate(current,location,out next) || next.Scheme!="https" || !next.IsDefaultPort ||
           next.UserInfo!="" || next.Fragment!="" ||
           !(next.Host=="github.com" || next.Host=="release-assets.githubusercontent.com" || next.Host=="objects.githubusercontent.com"))
           throw new InvalidDataException("Unexpected redirect from the release source.");
        return next;
    }
    static HttpWebResponse Fetch(Uri address) {
        for(int i=0;i<5;i++) {
            var request=(HttpWebRequest)WebRequest.Create(address);
            request.UserAgent="ClickSweep-Updater/"+Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
            request.AllowAutoRedirect=false; request.Timeout=15000; request.ReadWriteTimeout=30000;
            var response=(HttpWebResponse)request.GetResponse();
            if(response.StatusCode==HttpStatusCode.OK) return response;
            using(response) {
                switch((int)response.StatusCode) {
                    case 301: case 302: case 303: case 307: case 308:
                        address=Redirect(address,response.Headers["Location"]); break;
                    default: throw new IOException("Release asset unavailable.");
                }
            }
        }
        throw new InvalidDataException("Too many GitHub redirects.");
    }
    static void Read(string source,string name,Stream output,long limit) {
        HttpWebResponse response=null;
        Stream stream;
        if(Path.IsPathRooted(source)) {
            stream=File.OpenRead(Path.Combine(source,name));
        } else {
            response=Fetch(Asset(source,name));
            stream=response.GetResponseStream();
        }
        using(response) using(stream) {
            var bytes=new byte[65536]; int n;
            while((n=stream.Read(bytes,0,bytes.Length))>0) {
                limit-=n; if(limit<0) throw new InvalidDataException("The update exceeds the declared size.");
                output.Write(bytes,0,n);
            }
        }
    }
    static void CheckPath(string path) {
        for(string part=Path.GetFullPath(path);part!=null;part=Path.GetDirectoryName(part)) {
            try {
                if((File.GetAttributes(part)&FileAttributes.ReparsePoint)!=0)
                    throw new InvalidDataException("Update paths cannot contain links or junctions.");
            } catch(FileNotFoundException) {
                // A new cache or download may not exist yet. Check its parents too.
            } catch(DirectoryNotFoundException) {}
        }
    }
    public static bool Matches(string path,Release item) {
        CheckPath(path);
        using(var file=File.OpenRead(path)) return Matches(file,item);
    }
    // The non-shell .NET Framework child inherits the lock so the dashboard
    // can exit without waiting for Windows Installer to replace it.
    public static FileStream LockInstaller(string path,Release item) {
        CheckPath(path);
        var file=File.Open(path,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Inheritable);
        try {
            CheckPath(path);
            if(!Matches(file,item)) throw new InvalidDataException("Installer verification failed.");
            return file;
        } catch { file.Dispose(); throw; }
    }
    static bool Matches(FileStream file,Release item) {
        file.Position=0;
        using(var sha=SHA256.Create())
            return file.Length==item.size && BitConverter.ToString(sha.ComputeHash(file)).Replace("-","")==item.sha256;
    }
    public static Release Stage(string source,Version installed,string cache,out string path) {
        path=null;
        var json=new JavaScriptSerializer();
        Manifest envelope;
        using(var ms=new MemoryStream()) {
            Read(source,"latest.json",ms,16384);
            envelope=json.Deserialize<Manifest>(Encoding.UTF8.GetString(ms.ToArray()));
        }
        var data=Convert.FromBase64String(envelope.payload);
        using(var rsa=new RSACryptoServiceProvider(new CspParameters(24)))
        using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("ReleaseKey.xml"))) {
            rsa.PersistKeyInCsp=false;
            rsa.FromXmlString(reader.ReadToEnd());
            if(!rsa.VerifyData(data,"SHA256",Convert.FromBase64String(envelope.signature)))
                throw new InvalidDataException("Invalid ClickSweep release signature.");
        }
        var item=json.Deserialize<Release>(Encoding.UTF8.GetString(data));
        Version candidate;
        if(item.product!="ClickSweep-x64" || !Version.TryParse(item.version,out candidate) || candidate.Build<0 ||
           candidate.Revision!=-1 || candidate.ToString()!=item.version || item.size<1 || item.size>512L*1024*1024)
            throw new InvalidDataException("Invalid release metadata.");
        if(candidate<=installed) return null;
        CheckPath(cache);
        Directory.CreateDirectory(cache);
        CheckPath(cache);
        string filename="ClickSweep-"+candidate+"-x64.msi";
        var dest=Path.Combine(cache,filename);
        CheckPath(dest);
        if(!File.Exists(dest) || !Matches(dest,item)) {
            var tmp=Path.Combine(cache,Guid.NewGuid()+".partial");
            try {
                using(var file=File.Open(tmp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                    Read(source,filename,file,item.size);
                    if(!Matches(file,item)) throw new InvalidDataException("Installer verification failed.");
                }
                CheckPath(tmp);
                CheckPath(dest);
                if(File.Exists(dest)) File.Replace(tmp,dest,null); else File.Move(tmp,dest);
            } finally { if(File.Exists(tmp)) File.Delete(tmp); }
        }
        path=dest;return item;
    }
}

public partial class Dashboard {
    readonly string home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ClickSweep");
    string NodePath { get {var file=Path.Combine(root,"runtime","node.exe"); return File.Exists(file)?file:"node.exe";} }
    string UpdateSetting {get {return Path.Combine(home,"update-source.txt");}}
    string feed="",pendingFile;
    Releases.Release pending;
    bool checking;
    void SetupUpdates() {
        Bind("Updates",UpdateDialog);
        if(!String.Equals(root.TrimEnd('\\'),Path.Combine(home,"App"),StringComparison.OrdinalIgnoreCase)) {
            Button("Updates").ToolTip="Automatic updates require the installed Windows edition.";
            return;
        }
        if(File.Exists(UpdateSetting)) {
            try {feed=File.ReadAllText(UpdateSetting).Trim();} catch(IOException) {return;}
            if(feed!="") Window.Loaded+=delegate {CheckUpdate(false);};
        }
    }
    void UpdateDialog() {
        if(!String.Equals(root.TrimEnd('\\'),Path.Combine(home,"App"),StringComparison.OrdinalIgnoreCase)){
            Alert("ClickSweep "+CurrentVersion()+"\nInstall the Windows MSI to enable automatic updates.");return;
        }
        if(checking){Alert("Checking the configured release source…");return;}
        var panel=new StackPanel{Margin=new Thickness(24),Width=440};
        var popup=new Window{Owner=Window,Title="ClickSweep "+CurrentVersion()+" • Updates",Content=panel,SizeToContent=SizeToContent.WidthAndHeight,WindowStartupLocation=WindowStartupLocation.CenterOwner,ResizeMode=ResizeMode.NoResize,FontSize=15};
        panel.Children.Add(Text("Automatic updates",true));
        panel.Children.Add(new TextBlock{Text="Enter a public GitHub repository URL, a trusted folder or a direct HTTPS directory with latest.json. ClickSweep checks on launch and installs verified upgrades when you close the dashboard. Leave blank to disable.",TextWrapping=TextWrapping.Wrap,Margin=new Thickness(0,10,0,12)});
        var input=new TextBox{Text=feed,Padding=new Thickness(7)};
        panel.Children.Add(input);
        if(pending!=null) panel.Children.Add(Text("Version "+pending.version+" is ready to install on exit."));
        var save=new Button{Content="Save and check",IsDefault=true,Margin=new Thickness(0,14,0,0),Padding=new Thickness(12,7,12,7)};
        save.Click+=delegate{popup.DialogResult=true;};panel.Children.Add(save);
        if(popup.ShowDialog()!=true) return;
        string next=input.Text.Trim();
        Directory.CreateDirectory(home);
        File.WriteAllText(UpdateSetting,next);
        feed=next;pending=null;pendingFile=null;
        if(feed!="") CheckUpdate(true);else Button("Updates").Content="Updates";
    }
    static Version CurrentVersion(){return new Version(Assembly.GetExecutingAssembly().GetName().Version.ToString(3));}
    async void CheckUpdate(bool manual) {
        if(checking) return;
        checking=true;
        try {
            string file=null;
            var verified=await Task.Run(()=>Releases.Stage(feed,CurrentVersion(),Path.Combine(home,"Updates"),out file));
            pending=verified;pendingFile=file;
            Button("Updates").Content=pending==null?"Updates":"Update ready";
            if(manual && Window.IsVisible) Alert(pending==null?"ClickSweep is current.":"Verified version "+pending.version+" will install on exit.");
        } catch(Exception ex) {
            Button("Updates").Content="Update failed";
            Button("Updates").ToolTip=ex.Message;
            if(manual && Window.IsVisible) Alert(ex.Message);
        } finally {checking=false;}
    }
    public void ApplyUpdate() {
        if(pending==null || pendingFile==null) return;
        var start=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),
            "/i "+Quote(pendingFile)+" /passive /norestart"){UseShellExecute=false};
        using(Releases.LockInstaller(pendingFile,pending))
        using(var installer=Process.Start(start)) {
            if(installer==null) throw new IOException("Windows Installer did not start.");
        }
    }
}
