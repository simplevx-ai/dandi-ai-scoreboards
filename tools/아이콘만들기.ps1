<#
  단디 아이콘 만들기 (단디 AI 점수판 · 시장마다 다른 그림) — 0.7
  - 단디 틀은 같음: 남색 둥근 네모 + 민트 테두리 + 흰 "단디"
  - 가운데 그림이 시장마다 다름(작은 크기에서도 구별되게 그림만 크게):
      co 코인선물  = 주황 비트코인 동전 + 오름 빨강▲·내림 파랑▼
      sp 현물코인  = 금색 ₩ 동전(업비트 원화)
      fu 나스닥선물 = 파란 NQ + 오르는 선
      kr 한국주식  = 태극(빨강·파랑)
      us 미국주식  = 초록 $
  - 크기별: 16~32 그림만 / 48~64 "단디"+그림 / 96 이상 "단디"+그림+민트 글자(-Label)
  - 만드는 것: -Out 폴더에 app.ico(16~256), icon-256.png
  실행: powershell -NoProfile -ExecutionPolicy Bypass -File 아이콘만들기.ps1 -Market co -Label 코인선물 -Out <폴더>
#>
param([string]$Market = 'co', [string]$Label = 'AI 점수', [string]$Out = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$dir = $Out
New-Item -ItemType Directory -Force $dir | Out-Null
function C([int]$r, [int]$g, [int]$b) { [System.Drawing.Color]::FromArgb($r, $g, $b) }
$navy = C 0x16 0x28 0x48
$mint = C 0x64 0xE2 0xC8
$white = [System.Drawing.Color]::White
$red = C 0xF0 0x4B 0x4B
$blue = C 0x4C 0x9A 0xFF
$fontName = 'Malgun Gothic'

function New-RoundRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Draw-Center($g, [string]$text, [single]$px, $color, [single]$cx, [single]$cy, [switch]$Bold, [string]$Font = $fontName) {
  $style = if ($Bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
  $f = New-Object System.Drawing.Font($Font, $px, $style, [System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat
  $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
  $br = New-Object System.Drawing.SolidBrush($color)
  $g.DrawString($text, $f, $br, (New-Object System.Drawing.RectangleF(($cx - 400), ($cy - 200), 800, 400)), $sf)
  $br.Dispose(); $f.Dispose(); $sf.Dispose()
}
function Fill-Circle($g, $color, [single]$cx, [single]$cy, [single]$r) {
  $b = New-Object System.Drawing.SolidBrush($color); $g.FillEllipse($b, $cx - $r, $cy - $r, 2 * $r, 2 * $r); $b.Dispose()
}
function Fill-Tri($g, $color, [single]$cx, [single]$cy, [single]$w, [bool]$up) {
  $h = $w * 0.85
  $pts = if ($up) { @((New-Object System.Drawing.PointF($cx, ($cy - $h / 2))), (New-Object System.Drawing.PointF(($cx + $w / 2), ($cy + $h / 2))), (New-Object System.Drawing.PointF(($cx - $w / 2), ($cy + $h / 2)))) }
         else { @((New-Object System.Drawing.PointF(($cx - $w / 2), ($cy - $h / 2))), (New-Object System.Drawing.PointF(($cx + $w / 2), ($cy - $h / 2))), (New-Object System.Drawing.PointF($cx, ($cy + $h / 2)))) }
  $b = New-Object System.Drawing.SolidBrush($color); $g.FillPolygon($b, [System.Drawing.PointF[]]$pts); $b.Dispose()
}

# 시장 그림: 가운데 (cx, cy), 크기 r(반지름 느낌), small=작은 아이콘이면 꾸밈을 뺌
function Draw-Symbol($g, [string]$mk, [single]$cx, [single]$cy, [single]$r, [bool]$small) {
  switch ($mk) {
    'co' {
      $ox = if ($small) { $cx } else { $cx - $r * 0.28 }
      Fill-Circle $g (C 0xF7 0x93 0x1A) $ox $cy $r
      Draw-Center $g 'B' ([single]($r * 1.25)) $white $ox ([single]($cy + $r * 0.04)) -Bold -Font 'Arial'
      $pw = [single][Math]::Max(1, $r * 0.11)
      $pen = New-Object System.Drawing.Pen($white, $pw)
      foreach ($dx in @(-0.13, 0.11)) {
        $x = [single]($ox + $r * $dx)
        $g.DrawLine($pen, $x, [single]($cy - $r * 0.72), $x, [single]($cy - $r * 0.48))
        $g.DrawLine($pen, $x, [single]($cy + $r * 0.50), $x, [single]($cy + $r * 0.74))
      }
      $pen.Dispose()
      if (-not $small) {
        Fill-Tri $g $red ([single]($cx + $r * 1.0)) ([single]($cy - $r * 0.42)) ([single]($r * 0.62)) $true
        Fill-Tri $g $blue ([single]($cx + $r * 1.0)) ([single]($cy + $r * 0.42)) ([single]($r * 0.62)) $false
      }
    }
    'sp' {
      Fill-Circle $g (C 0xF2 0xC9 0x4C) $cx $cy $r
      $pen = New-Object System.Drawing.Pen((C 0xC9 0x9A 0x22), [single][Math]::Max(1, $r * 0.1))
      $g.DrawEllipse($pen, $cx - $r * 0.82, $cy - $r * 0.82, $r * 1.64, $r * 1.64); $pen.Dispose()
      Draw-Center $g '₩' ([single]($r * 1.2)) $navy $cx ([single]($cy + $r * 0.05)) -Bold
    }
    'fu' {
      $ty = if ($small) { $cy } else { $cy - $r * 0.22 }
      Draw-Center $g 'NQ' ([single]($r * $(if ($small) { 1.35 } else { 1.15 }))) (C 0x5C 0xB8 0xFF) $cx $ty -Bold -Font 'Arial'
      if (-not $small) {
        $pen = New-Object System.Drawing.Pen($mint, [single]($r * 0.13))
        $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
        $pts = @((New-Object System.Drawing.PointF(($cx - $r * 0.95), ($cy + $r * 0.85))), (New-Object System.Drawing.PointF(($cx - $r * 0.35), ($cy + $r * 0.55))),
                 (New-Object System.Drawing.PointF(($cx + $r * 0.05), ($cy + $r * 0.72))), (New-Object System.Drawing.PointF(($cx + $r * 0.9), ($cy + $r * 0.25))))
        $g.DrawLines($pen, [System.Drawing.PointF[]]$pts); $pen.Dispose()
      }
    }
    'kr' {
      $rd = C 0xE0 0x3A 0x45; $bl = C 0x1F 0x5F 0xC8
      $b1 = New-Object System.Drawing.SolidBrush($rd); $b2 = New-Object System.Drawing.SolidBrush($bl)
      $g.FillPie($b1, $cx - $r, $cy - $r, 2 * $r, 2 * $r, 180, 180)
      $g.FillPie($b2, $cx - $r, $cy - $r, 2 * $r, 2 * $r, 0, 180)
      $h = $r / 2
      # 태극기처럼 왼쪽은 빨강이 아래로, 오른쪽은 파랑이 위로 들어간다
      $g.FillEllipse($b1, $cx - 2 * $h, $cy - $h, 2 * $h, 2 * $h)
      $g.FillEllipse($b2, $cx, $cy - $h, 2 * $h, 2 * $h)
      $b1.Dispose(); $b2.Dispose()
      $pen = New-Object System.Drawing.Pen($white, [single][Math]::Max(1, $r * 0.08))
      $g.DrawEllipse($pen, $cx - $r, $cy - $r, 2 * $r, 2 * $r); $pen.Dispose()
    }
    'us' {
      Draw-Center $g '$' ([single]($r * 2.0)) (C 0x3E 0xD5 0x98) $cx ([single]($cy + $r * 0.02)) -Bold -Font 'Arial'
    }
  }
}

function New-IconBitmap([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap($s, $s, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear([System.Drawing.Color]::Transparent)
  # 바탕(남색 둥근 네모)
  $bg = New-RoundRect 0 0 ($s - 0.01) ($s - 0.01) ([single]($s * 0.18))
  $g.FillPath((New-Object System.Drawing.SolidBrush($navy)), $bg)
  # 민트 테두리
  $bw = [single][Math]::Max(1, $s * 0.045)
  $m = [single]($s * 0.07)
  $fr = New-RoundRect $m $m ($s - 2 * $m) ($s - 2 * $m) ([single]($s * 0.13))
  $pen = New-Object System.Drawing.Pen($mint, $bw)
  $g.DrawPath($pen, $fr)
  if ($s -ge 96) {
    Draw-Center $g '단디' ([single]($s * 0.15)) $white ($s / 2) ([single]($s * 0.235)) -Bold
    Draw-Symbol $g $Market ([single]($s / 2)) ([single]($s * 0.52)) ([single]($s * 0.175)) $false
    Draw-Center $g $Label ([single]($s * $(if ($Label.Length -ge 4) { 0.105 } else { 0.115 }))) $mint ($s / 2) ([single]($s * 0.79)) -Bold
  }
  elseif ($s -ge 40) {
    Draw-Center $g '단디' ([single]($s * 0.21)) $white ($s / 2) ([single]($s * 0.29)) -Bold
    Draw-Symbol $g $Market ([single]($s / 2)) ([single]($s * 0.63)) ([single]($s * 0.21)) $true
  }
  else {
    Draw-Symbol $g $Market ([single]($s / 2)) ([single]($s / 2)) ([single]($s * 0.3)) $true
  }
  $pen.Dispose(); $g.Dispose()
  return $bmp
}

function Get-PngBytes($bmp) {
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $b = $ms.ToArray(); $ms.Dispose(); return , $b
}

# 256 미만은 BMP(DIB) 방식 — 윈폼 창 아이콘(.NET Framework)이 PNG 방식 작은 아이콘을 못 읽음
function Get-DibBytes($bmp) {
  $s = $bmp.Width
  $rect = New-Object System.Drawing.Rectangle(0, 0, $s, $s)
  $bd = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $px = New-Object byte[] ($bd.Stride * $s)
  [System.Runtime.InteropServices.Marshal]::Copy($bd.Scan0, $px, 0, $px.Length)
  $bmp.UnlockBits($bd)
  $maskStride = [int]([Math]::Floor(($s + 31) / 32) * 4)
  $ms = New-Object System.IO.MemoryStream
  $w = New-Object System.IO.BinaryWriter($ms)
  $w.Write([uint32]40); $w.Write([int32]$s); $w.Write([int32]($s * 2)); $w.Write([uint16]1); $w.Write([uint16]32)
  $w.Write([uint32]0); $w.Write([uint32]($s * $s * 4 + $maskStride * $s)); $w.Write([int32]0); $w.Write([int32]0); $w.Write([uint32]0); $w.Write([uint32]0)
  for ($y = $s - 1; $y -ge 0; $y--) { $w.Write($px, $y * $bd.Stride, $s * 4) }
  for ($y = $s - 1; $y -ge 0; $y--) {
    $row = New-Object byte[] $maskStride
    for ($x = 0; $x -lt $s; $x++) { if ($px[$y * $bd.Stride + $x * 4 + 3] -eq 0) { $row[[int][Math]::Floor($x / 8)] = $row[[int][Math]::Floor($x / 8)] -bor (0x80 -shr ($x % 8)) } }
    $w.Write($row)
  }
  $w.Flush(); $b = $ms.ToArray(); $w.Dispose(); return , $b
}

# ---- app.ico (16~128은 BMP, 256은 PNG — 윈도우 표준 방식) ----
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = @()
foreach ($s in $sizes) {
  $bm = New-IconBitmap $s
  if ($s -ge 256) { $pngs += , (Get-PngBytes $bm) } else { $pngs += , (Get-DibBytes $bm) }
  if ($s -eq 256) { $bm.Save((Join-Path $dir 'icon-256.png'), [System.Drawing.Imaging.ImageFormat]::Png) }
  if ($s -eq 48 -or $s -eq 32) { $bm.Save((Join-Path $dir "icon-$s.png"), [System.Drawing.Imaging.ImageFormat]::Png) }
  $bm.Dispose()
}
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$sizes.Count)
$off = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]; $wb = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$wb); $bw.Write([byte]$wb); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32)
  $bw.Write([uint32]$pngs[$i].Length); $bw.Write([uint32]$off)
  $off += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write($p) }
$bw.Flush()
[IO.File]::WriteAllBytes((Join-Path $dir 'app.ico'), $ms.ToArray())
$bw.Dispose()

Write-Output "만듦: $dir\app.ico ($Market $Label)"
