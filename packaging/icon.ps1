# Render the existing ClickSweep checkmark at native Windows icon sizes.
Add-Type -AssemblyName System.Drawing
$path=Join-Path $PSScriptRoot '..\desktop\ClickSweep.ico'
$sizes=16,20,24,32,40,48,64,128,256
$images=foreach($n in $sizes) {
 $bmp=New-Object Drawing.Bitmap $n,$n
 $g=[Drawing.Graphics]::FromImage($bmp)
 $g.SmoothingMode='AntiAlias'
 $g.ScaleTransform(($n/64.0),($n/64.0))
 $shape=New-Object Drawing.Drawing2D.GraphicsPath
 foreach($a in @(@(1,1,180),@(35,1,270),@(35,35,0),@(1,35,90))){ $shape.AddArc($a[0],$a[1],28,28,$a[2],90) }
 $shape.CloseFigure()
 $bg=New-Object Drawing.Drawing2D.LinearGradientBrush ([Drawing.Point]::new(0,0)),([Drawing.Point]::new(64,64)),([Drawing.Color]::FromArgb(22,65,85)),([Drawing.Color]::FromArgb(6,21,42))
 $g.FillPath($bg,$shape)
 $pen=[Drawing.Pen]::new([Drawing.Color]::FromArgb(68,230,185),5)
 $pen.LineJoin='Round';$pen.StartCap='Round';$pen.EndCap='Round'
 $g.DrawLines($pen,[Drawing.Point[]]@('38,15','14,15','14,49','47,49','47,39'))
 $pen.Color=[Drawing.Color]::White
 $g.DrawLines($pen,[Drawing.Point[]]@('24,30','32,38','52,16'))
 $stream=New-Object IO.MemoryStream
 $bmp.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
 [pscustomobject]@{size=$n;bytes=$stream.ToArray()}
 $stream.Dispose();$g.Dispose();$bmp.Dispose();$pen.Dispose();$bg.Dispose();$shape.Dispose()
}
$w=New-Object IO.BinaryWriter ([IO.File]::Create($path))
try{
 $w.Write([uint16]0);$w.Write([uint16]1);$w.Write([uint16]$images.Count)
 $offset=6+16*$images.Count
 foreach($i in $images){
  $w.Write([byte]($i.size%256));$w.Write([byte]($i.size%256));$w.Write([uint16]0)
  $w.Write([uint16]1);$w.Write([uint16]32);$w.Write([int]$i.bytes.Length);$w.Write([int]$offset)
  $offset+=$i.bytes.Length
 }
 foreach($i in $images){$w.Write([byte[]]$i.bytes)}
} finally {$w.Dispose()}
