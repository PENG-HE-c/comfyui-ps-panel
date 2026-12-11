/*
 * NewDocumentFromPreset.jsx
 * Creates new documents from common presets for web, print, social media,
 * and mobile design with proper DPI and color settings.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    var savedUnits = app.preferences.rulerUnits;
    var savedBgColor = app.backgroundColor;

    try {
        var dlg = new Window("dialog", "New Document from Preset");

        var catPanel = dlg.add("panel", undefined, "Category");
        var catDrop = catPanel.add("dropdownlist", undefined, [
            "Web Design", "Social Media", "Print", "Mobile App", "Photo", "Custom"
        ]);
        catDrop.selection = 0;

        var presetPanel = dlg.add("panel", undefined, "Preset");
        var presetDrop = presetPanel.add("dropdownlist", undefined, getPresetsForCategory(0));
        presetDrop.selection = 0;

        catDrop.onChange = function () {
            presetDrop.removeAll();
            var presets = getPresetsForCategory(catDrop.selection.index);
            for (var i = 0; i < presets.length; i++) {
                presetDrop.add("item", presets[i]);
            }
            presetDrop.selection = 0;
        };

        var customPanel = dlg.add("panel", undefined, "Custom Size");
        customPanel.orientation = "column";
        customPanel.alignChildren = ["left", "center"];
        var cWGrp = customPanel.add("group");
        cWGrp.add("statictext", undefined, "Width:");
        var customW = cWGrp.add("edittext", undefined, "1920");
        customW.characters = 6;
        var cHGrp = customPanel.add("group");
        cHGrp.add("statictext", undefined, "Height:");
        var customH = cHGrp.add("edittext", undefined, "1080");
        customH.characters = 6;
        var cUnitGrp = customPanel.add("group");
        cUnitGrp.add("statictext", undefined, "Units:");
        var unitDrop = cUnitGrp.add("dropdownlist", undefined, ["Pixels", "Inches", "Centimeters", "Millimeters"]);
        unitDrop.selection = 0;
        var cDpiGrp = customPanel.add("group");
        cDpiGrp.add("statictext", undefined, "DPI:");
        var customDpi = cDpiGrp.add("edittext", undefined, "72");
        customDpi.characters = 6;

        var optPanel = dlg.add("panel", undefined, "Options");
        optPanel.orientation = "column";
        optPanel.alignChildren = ["left", "center"];
        var modeDrop = optPanel.add("dropdownlist", undefined, ["RGB", "CMYK", "Grayscale"]);
        modeDrop.selection = 0;
        var bitDrop = optPanel.add("dropdownlist", undefined, ["8-bit", "16-bit", "32-bit"]);
        bitDrop.selection = 0;
        var bgDrop = optPanel.add("dropdownlist", undefined, ["White", "Transparent", "Black"]);
        bgDrop.selection = 0;

        var nameGrp = dlg.add("group");
        nameGrp.add("statictext", undefined, "Name:");
        var nameField = nameGrp.add("edittext", undefined, "Untitled");
        nameField.characters = 25;

        var buttons = dlg.add("group");
        buttons.add("button", undefined, "Create", { name: "ok" });
        buttons.add("button", undefined, "Cancel", { name: "cancel" });

        if (dlg.show() !== 1) return;

        // documents.add throws a generic error for this unsupported combination
        if (modeDrop.selection.index === 1 && bitDrop.selection.index === 2) {
            alert("CMYK does not support 32-bit depth.");
            return;
        }

        var presetData = getPresetData(catDrop.selection.index, presetDrop.selection.index);
        var isCustom = (catDrop.selection.index === 5);

        var width, height, dpi, unitType;

        if (isCustom) {
            width = parseFloat(customW.text);
            height = parseFloat(customH.text);
            dpi = parseInt(customDpi.text, 10);
            var units = ["px", "in", "cm", "mm"];
            unitType = units[unitDrop.selection.index];
        } else {
            width = presetData.w;
            height = presetData.h;
            dpi = presetData.dpi;
            unitType = presetData.unit;
        }

        if (isNaN(width) || width <= 0 || isNaN(height) || height <= 0 || isNaN(dpi) || dpi <= 0) {
            alert("Please enter valid positive numbers for width, height, and DPI.");
            return;
        }

        var docMode;
        switch (modeDrop.selection.index) {
            case 0: docMode = NewDocumentMode.RGB; break;
            case 1: docMode = NewDocumentMode.CMYK; break;
            case 2: docMode = NewDocumentMode.GRAYSCALE; break;
        }

        var fills = [DocumentFill.WHITE, DocumentFill.TRANSPARENT, DocumentFill.BACKGROUNDCOLOR];
        if (bgDrop.selection.index === 2) {
            app.backgroundColor = makeSolidColor(0, 0, 0);
        }
        var docFill = fills[bgDrop.selection.index];

        var bitsMap = [BitsPerChannelType.EIGHT, BitsPerChannelType.SIXTEEN, BitsPerChannelType.THIRTYTWO];

        app.preferences.rulerUnits = Units.PIXELS;
        var newDoc = app.documents.add(
            UnitValue(width, unitType),
            UnitValue(height, unitType),
            dpi, nameField.text, docMode, docFill, 1,
            bitsMap[bitDrop.selection.index]
        );

        alert("Created: " + nameField.text + " (" + width + unitType + " x " + height + unitType + " @ " + dpi + "dpi)");

    } catch (e) {
        alert("Error: " + e.message);
    } finally {
        app.preferences.rulerUnits = savedUnits;
        // documents.add consumes the background fill immediately, so the
        // original background color can be restored right away
        app.backgroundColor = savedBgColor;
    }

    function getPresetsForCategory(catIdx) {
        var presets = {
            0: ["Web 1920x1080", "Web 1440x900", "Web 1366x768", "Banner 728x90", "Banner 300x250", "Hero 1920x600"],
            1: ["Instagram Post 1080x1080", "Instagram Story 1080x1920", "Facebook Cover 820x312", "Facebook Post 1200x630", "Twitter Header 1500x500", "YouTube Thumbnail 1280x720", "LinkedIn Banner 1584x396", "Pinterest Pin 1000x1500"],
            2: ["A4 Portrait 210x297mm", "A4 Landscape 297x210mm", "Letter 8.5x11in", "A3 297x420mm", "A5 148x210mm", "Business Card 3.5x2in", "Poster 18x24in", "Flyer 5.5x8.5in"],
            3: ["iPhone 15 Pro 1179x2556", "iPad Pro 2048x2732", "Android Phone 1080x2400", "Android Tablet 1600x2560", "App Icon 1024x1024"],
            4: ["4x6 Print", "5x7 Print", "8x10 Print", "11x14 Print", "16x20 Print", "Square 12x12in"],
            5: ["Custom"]
        };
        return presets[catIdx] || ["Custom"];
    }

    function getPresetData(catIdx, presetIdx) {
        var data = {
            "0_0": { w: 1920, h: 1080, dpi: 72, unit: "px" },
            "0_1": { w: 1440, h: 900, dpi: 72, unit: "px" },
            "0_2": { w: 1366, h: 768, dpi: 72, unit: "px" },
            "0_3": { w: 728, h: 90, dpi: 72, unit: "px" },
            "0_4": { w: 300, h: 250, dpi: 72, unit: "px" },
            "0_5": { w: 1920, h: 600, dpi: 72, unit: "px" },
            "1_0": { w: 1080, h: 1080, dpi: 72, unit: "px" },
            "1_1": { w: 1080, h: 1920, dpi: 72, unit: "px" },
            "1_2": { w: 820, h: 312, dpi: 72, unit: "px" },
            "1_3": { w: 1200, h: 630, dpi: 72, unit: "px" },
            "1_4": { w: 1500, h: 500, dpi: 72, unit: "px" },
            "1_5": { w: 1280, h: 720, dpi: 72, unit: "px" },
            "1_6": { w: 1584, h: 396, dpi: 72, unit: "px" },
            "1_7": { w: 1000, h: 1500, dpi: 72, unit: "px" },
            "2_0": { w: 210, h: 297, dpi: 300, unit: "mm" },
            "2_1": { w: 297, h: 210, dpi: 300, unit: "mm" },
            "2_2": { w: 8.5, h: 11, dpi: 300, unit: "in" },
            "2_3": { w: 297, h: 420, dpi: 300, unit: "mm" },
            "2_4": { w: 148, h: 210, dpi: 300, unit: "mm" },
            "2_5": { w: 3.5, h: 2, dpi: 300, unit: "in" },
            "2_6": { w: 18, h: 24, dpi: 300, unit: "in" },
            "2_7": { w: 5.5, h: 8.5, dpi: 300, unit: "in" },
            "3_0": { w: 1179, h: 2556, dpi: 72, unit: "px" },
            "3_1": { w: 2048, h: 2732, dpi: 72, unit: "px" },
            "3_2": { w: 1080, h: 2400, dpi: 72, unit: "px" },
            "3_3": { w: 1600, h: 2560, dpi: 72, unit: "px" },
            "3_4": { w: 1024, h: 1024, dpi: 72, unit: "px" },
            "4_0": { w: 4, h: 6, dpi: 300, unit: "in" },
            "4_1": { w: 5, h: 7, dpi: 300, unit: "in" },
            "4_2": { w: 8, h: 10, dpi: 300, unit: "in" },
            "4_3": { w: 11, h: 14, dpi: 300, unit: "in" },
            "4_4": { w: 16, h: 20, dpi: 300, unit: "in" },
            "4_5": { w: 12, h: 12, dpi: 300, unit: "in" }
        };
        return data[catIdx + "_" + presetIdx] || { w: 1920, h: 1080, dpi: 72, unit: "px" };
    }

    function makeSolidColor(r, g, b) {
        var c = new SolidColor();
        c.rgb.red = r; c.rgb.green = g; c.rgb.blue = b;
        return c;
    }
})();
