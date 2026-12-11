/*
 * PreferencesBackupRestore.jsx
 * Backs up and restores key Photoshop preferences/settings.
 * Saves ruler units, type units, grid settings, and guide prefs.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    // Polyfill JSON.stringify for ExtendScript — MUST be defined before its first use
    // below (it was previously defined at the end of the script, so the backup branch
    // threw "JSON is undefined").
    if (typeof JSON === "undefined") {
        JSON = {};
        JSON.stringify = function (obj) {
            if (typeof obj !== "object") return String(obj);
            var parts = [];
            for (var k in obj) parts.push('"' + k + '":' + obj[k]);
            return "{" + parts.join(",") + "}";
        };
    }

    var prefsFile = new File(Folder.desktop.fsName + "/PhotoshopPrefsBackup.txt");

    var dlg = new Window("dialog", "Preferences Backup/Restore");

    var actionPanel = dlg.add("panel", undefined, "Action");
    var backupRadio = actionPanel.add("radiobutton", undefined, "Backup current preferences");
    var restoreRadio = actionPanel.add("radiobutton", undefined, "Restore from backup");
    var resetRadio = actionPanel.add("radiobutton", undefined, "Reset to defaults");
    backupRadio.value = true;

    var infoPanel = dlg.add("panel", undefined, "Current Settings");
    infoPanel.orientation = "column";
    infoPanel.alignChildren = ["left", "center"];
    infoPanel.add("statictext", undefined, "Ruler Units: " + app.preferences.rulerUnits);
    infoPanel.add("statictext", undefined, "Type Units: " + app.preferences.typeUnits);

    var filePanel = dlg.add("panel", undefined, "Backup File");
    filePanel.orientation = "row";
    var fileField = filePanel.add("edittext", undefined, prefsFile.fsName);
    fileField.characters = 35;
    var browseBtn = filePanel.add("button", undefined, "...");

    browseBtn.onClick = function () {
        if (backupRadio.value) {
            var f = File.saveDialog("Save preferences backup", "Text:*.txt");
            if (f) fileField.text = f.fsName;
        } else {
            var f2 = File.openDialog("Open preferences backup", "Text:*.txt");
            if (f2) fileField.text = f2.fsName;
        }
    };

    var buttons = dlg.add("group");
    buttons.add("button", undefined, "Execute", { name: "ok" });
    buttons.add("button", undefined, "Cancel", { name: "cancel" });

    if (dlg.show() !== 1) return;

    if (backupRadio.value) {
        var backup = {};
        // Write canonical enum strings via an explicit map so restore (which matches
        // those exact strings) is robust across PS builds, where enum.toString() can vary.
        backup.rulerUnits = rulerUnitsToString(app.preferences.rulerUnits);
        backup.typeUnits = typeUnitsToString(app.preferences.typeUnits);
        backup.colorPicker = app.colorSettings;
        backup.foregroundColor = {
            r: Math.round(app.foregroundColor.rgb.red),
            g: Math.round(app.foregroundColor.rgb.green),
            b: Math.round(app.foregroundColor.rgb.blue)
        };
        backup.backgroundColor = {
            r: Math.round(app.backgroundColor.rgb.red),
            g: Math.round(app.backgroundColor.rgb.green),
            b: Math.round(app.backgroundColor.rgb.blue)
        };
        backup.displayDialogs = dialogModesToString(app.displayDialogs);
        backup.version = app.version;
        backup.date = new Date().toString();

        var content = "";
        for (var key in backup) {
            if (typeof backup[key] === "object") {
                content += key + "=" + JSON.stringify(backup[key]) + "\n";
            } else {
                content += key + "=" + backup[key] + "\n";
            }
        }

        var saveFile = new File(fileField.text);
        saveFile.encoding = "UTF-8";
        // File.open returns false on failure (read-only folder, invalid path), no throw.
        if (!saveFile.open("w")) { alert("Could not write file:\n" + saveFile.fsName); return; }
        saveFile.write(content);
        saveFile.close();
        alert("Preferences backed up to:\n" + saveFile.fsName);

    } else if (restoreRadio.value) {
        var loadFile = new File(fileField.text);
        if (!loadFile.exists) { alert("Backup file not found."); return; }

        loadFile.open("r");
        var lines = [];
        while (!loadFile.eof) lines.push(loadFile.readln());
        loadFile.close();

        var prefs = {};
        for (var i = 0; i < lines.length; i++) {
            var eqPos = lines[i].indexOf("=");
            if (eqPos > 0) {
                prefs[lines[i].substring(0, eqPos)] = lines[i].substring(eqPos + 1);
            }
        }

        // Restore settings
        if (prefs.rulerUnits) {
            var rulerMap = {
                "Units.PIXELS": Units.PIXELS, "Units.INCHES": Units.INCHES,
                "Units.CM": Units.CM, "Units.MM": Units.MM,
                "Units.POINTS": Units.POINTS, "Units.PICAS": Units.PICAS,
                "Units.PERCENT": Units.PERCENT
            };
            if (rulerMap[prefs.rulerUnits]) app.preferences.rulerUnits = rulerMap[prefs.rulerUnits];
        }

        if (prefs.typeUnits) {
            var typeMap = {
                "TypeUnits.PIXELS": TypeUnits.PIXELS, "TypeUnits.POINTS": TypeUnits.POINTS,
                "TypeUnits.MM": TypeUnits.MM
            };
            if (typeMap[prefs.typeUnits]) app.preferences.typeUnits = typeMap[prefs.typeUnits];
        }

        if (prefs.displayDialogs) {
            var ddMap = {
                "DialogModes.ALL": DialogModes.ALL,
                "DialogModes.ERROR": DialogModes.ERROR,
                "DialogModes.NO": DialogModes.NO
            };
            if (ddMap[prefs.displayDialogs]) app.displayDialogs = ddMap[prefs.displayDialogs];
        }
        // app.colorSettings is a plain string (a color-settings preset name), written
        // as a key=value line (not through the JSON polyfill), so it round-trips
        // unmodified. Assigning an unknown preset name throws — ignore that.
        if (prefs.colorPicker !== undefined) {
            try { app.colorSettings = prefs.colorPicker; } catch (eCS) {}
        }
        if (prefs.foregroundColor) {
            var fg = parseRgb(prefs.foregroundColor);
            if (fg) {
                var fgc = new SolidColor();
                fgc.rgb.red = fg.r; fgc.rgb.green = fg.g; fgc.rgb.blue = fg.b;
                app.foregroundColor = fgc;
            }
        }
        if (prefs.backgroundColor) {
            var bg = parseRgb(prefs.backgroundColor);
            if (bg) {
                var bgc = new SolidColor();
                bgc.rgb.red = bg.r; bgc.rgb.green = bg.g; bgc.rgb.blue = bg.b;
                app.backgroundColor = bgc;
            }
        }

        alert("Preferences restored from backup.\nSome settings may require Photoshop restart.");

    } else if (resetRadio.value) {
        app.preferences.rulerUnits = Units.PIXELS;
        app.preferences.typeUnits = TypeUnits.POINTS;
        app.displayDialogs = DialogModes.ALL;

        var defaultFg = new SolidColor();
        defaultFg.rgb.red = 0; defaultFg.rgb.green = 0; defaultFg.rgb.blue = 0;
        app.foregroundColor = defaultFg;

        var defaultBg = new SolidColor();
        defaultBg.rgb.red = 255; defaultBg.rgb.green = 255; defaultBg.rgb.blue = 255;
        app.backgroundColor = defaultBg;

        alert("Preferences reset to defaults.");
    }

    // Map enum values to canonical "Units.PIXELS"-style strings the restore branch expects.
    function rulerUnitsToString(u) {
        switch (u) {
            case Units.PIXELS: return "Units.PIXELS";
            case Units.INCHES: return "Units.INCHES";
            case Units.CM: return "Units.CM";
            case Units.MM: return "Units.MM";
            case Units.POINTS: return "Units.POINTS";
            case Units.PICAS: return "Units.PICAS";
            case Units.PERCENT: return "Units.PERCENT";
            default: return String(u);
        }
    }

    function typeUnitsToString(u) {
        switch (u) {
            case TypeUnits.PIXELS: return "TypeUnits.PIXELS";
            case TypeUnits.POINTS: return "TypeUnits.POINTS";
            case TypeUnits.MM: return "TypeUnits.MM";
            default: return String(u);
        }
    }

    function dialogModesToString(d) {
        switch (d) {
            case DialogModes.ALL: return "DialogModes.ALL";
            case DialogModes.ERROR: return "DialogModes.ERROR";
            case DialogModes.NO: return "DialogModes.NO";
            default: return String(d);
        }
    }

    function parseRgb(s) {
        var r = s.match(/"r"\s*:\s*(\d+)/);
        var g = s.match(/"g"\s*:\s*(\d+)/);
        var b = s.match(/"b"\s*:\s*(\d+)/);
        if (r && g && b) return { r: parseInt(r[1], 10), g: parseInt(g[1], 10), b: parseInt(b[1], 10) };
        return null;
    }
})();
