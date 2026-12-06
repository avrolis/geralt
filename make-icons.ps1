Add-Type -AssemblyName System.Drawing
function New-CatIcon([int]$size, [string]$path, [double]$scale) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::FromArgb(232, 131, 58))
  $s = $size * $scale; $o = ($size - $s) / 2
  function P([double]$x, [double]$y) { New-Object System.Drawing.PointF ([float]($o + $x * $s)), ([float]($o + $y * $s)) }
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 248, 240))
  $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(60, 40, 30))
  $pink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(240, 140, 150))
  # уши
  $g.FillPolygon($white, [System.Drawing.PointF[]]@((P 0.16 0.42), (P 0.22 0.08), (P 0.46 0.30)))
  $g.FillPolygon($white, [System.Drawing.PointF[]]@((P 0.84 0.42), (P 0.78 0.08), (P 0.54 0.30)))
  # голова
  $g.FillEllipse($white, [float]($o + 0.12 * $s), [float]($o + 0.22 * $s), [float](0.76 * $s), [float](0.66 * $s))
  # глаза
  $g.FillEllipse($dark, [float]($o + 0.30 * $s), [float]($o + 0.44 * $s), [float](0.10 * $s), [float](0.13 * $s))
  $g.FillEllipse($dark, [float]($o + 0.60 * $s), [float]($o + 0.44 * $s), [float](0.10 * $s), [float](0.13 * $s))
  # нос
  $g.FillPolygon($pink, [System.Drawing.PointF[]]@((P 0.45 0.62), (P 0.55 0.62), (P 0.50 0.68)))
  # усы
  $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(60, 40, 30)), ([float]($s * 0.012))
  $g.DrawLine($pen, (P 0.20 0.64), (P 0.38 0.66)); $g.DrawLine($pen, (P 0.20 0.72), (P 0.38 0.69))
  $g.DrawLine($pen, (P 0.80 0.64), (P 0.62 0.66)); $g.DrawLine($pen, (P 0.80 0.72), (P 0.62 0.69))
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
New-CatIcon 192 (Join-Path $dir 'icon-192.png') 0.86
New-CatIcon 512 (Join-Path $dir 'icon-512.png') 0.86
New-CatIcon 512 (Join-Path $dir 'icon-maskable-512.png') 0.62
