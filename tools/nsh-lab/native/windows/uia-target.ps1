Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form
$form.Text = 'OpenChamber Windows proof tool check'
$button = New-Object Windows.Forms.Button
$button.Text = 'Probe button'
$button.Add_Click({ $form.Text = 'Invoked from outside the process' })
$form.Controls.Add($button)
$form.Show()
Write-Output "Target $PID created HWND $($form.Handle.ToInt64()), visible=$($form.Visible)"
[Windows.Forms.Application]::Run()
