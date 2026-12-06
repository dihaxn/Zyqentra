# Renders one 1080x1080 catalog picture per service into assets/whatsapp/catalog/.
# Run from the repo root:  powershell -NoProfile -File scripts/make-catalog-images.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'assets\whatsapp\catalog'
New-Item -ItemType Directory -Force $out | Out-Null
$logo = New-Object System.Drawing.Bitmap (Join-Path $root 'assets\facebook\profile-picture.png')

$items = @(
  @{ File = 'website-design-development'; Title = @('Website Design', '& Development'); Sub = 'Fast, mobile-friendly websites' },
  @{ File = 'custom-web-applications'; Title = @('Custom Web', 'Applications'); Sub = 'Apps, portals and dashboards' },
  @{ File = 'ai-integration-chatbots'; Title = @('AI Integration', '& Chatbots'); Sub = 'Assistants connected to your tools' },
  @{ File = 'business-process-automation'; Title = @('Business Process', 'Automation'); Sub = 'Automate repetitive work' },
  @{ File = 'ecommerce-websites'; Title = @('E-commerce', 'Websites'); Sub = 'Online stores with secure checkout' },
  @{ File = 'website-maintenance-support'; Title = @('Website Maintenance', '& Support'); Sub = 'Updates, security, speed and SEO' }
)

$orange = [System.Drawing.Color]::FromArgb(255, 234, 88, 12)
$white = [System.Drawing.Color]::FromArgb(255, 245, 245, 245)
$gray = [System.Drawing.Color]::FromArgb(255, 163, 163, 163)
$black = $logo.GetPixel(2, 2)

foreach ($item in $items) {
  $bmp = New-Object System.Drawing.Bitmap 1080, 1080
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.InterpolationMode = 'HighQualityBicubic'
  $g.Clear($black)

  # diagonal orange accent, top right
  $accent = New-Object System.Drawing.Drawing2D.GraphicsPath
  $accent.AddPolygon(@(
      (New-Object System.Drawing.Point 1080, 0),
      (New-Object System.Drawing.Point 1080, 260),
      (New-Object System.Drawing.Point 820, 0)))
  $g.FillPath((New-Object System.Drawing.SolidBrush $orange), $accent)

  $g.DrawImage($logo, 70, 60, 200, 200)

  $titleFont = New-Object System.Drawing.Font 'Bahnschrift SemiBold', 88, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $subFont = New-Object System.Drawing.Font 'Bahnschrift', 46, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $footFont = New-Object System.Drawing.Font 'Bahnschrift SemiBold', 34, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
  $whiteBrush = New-Object System.Drawing.SolidBrush $white
  $grayBrush = New-Object System.Drawing.SolidBrush $gray
  $orangeBrush = New-Object System.Drawing.SolidBrush $orange

  $y = 480
  foreach ($line in $item.Title) {
    $g.DrawString($line, $titleFont, $whiteBrush, 70, $y)
    $y += 104
  }
  $g.FillRectangle($orangeBrush, 76, ($y + 24), 150, 10)
  $g.DrawString($item.Sub, $subFont, $grayBrush, 70, ($y + 56))
  $g.DrawString('ZYQENTRA LABS  |  SRI LANKA', $footFont, $orangeBrush, 70, 975)

  $bmp.Save((Join-Path $out ($item.File + '.png')), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
}
$logo.Dispose()
Get-ChildItem $out | Select-Object Name, Length
