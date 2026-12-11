/*
 * HistogramAnalyzer.jsx
 * Analyzes the histogram of the current document and provides
 * statistics: mean, median, standard deviation, clipping info.
 * Works on: Mac and Windows | Photoshop CS6+
 */
#target photoshop

(function () {
    if (!app.documents.length) { alert("No document open."); return; }

    var doc = app.activeDocument;

    // Use the document's composite (luminosity) histogram. doc.channels[0] is just the
    // Red channel on RGB documents, so its stats would not describe the whole image.
    var histogram;
    try {
        histogram = doc.histogram;
    } catch (eHist) {
        histogram = doc.channels[0].histogram; // fallback for modes without a composite histogram
    }

    var totalPixels = 0;
    var sum = 0;
    var min = 255;
    var max = 0;

    for (var i = 0; i < 256; i++) {
        totalPixels += histogram[i];
        sum += i * histogram[i];
        if (histogram[i] > 0) {
            if (i < min) min = i;
            if (i > max) max = i;
        }
    }

    if (totalPixels === 0) { alert("No pixel data to analyze."); return; }
    var mean = sum / totalPixels;

    // Median
    var cumulative = 0;
    var median = 0;
    for (var m = 0; m < 256; m++) {
        cumulative += histogram[m];
        if (cumulative >= totalPixels / 2) {
            median = m;
            break;
        }
    }

    // Standard deviation
    var varianceSum = 0;
    for (var s = 0; s < 256; s++) {
        varianceSum += histogram[s] * Math.pow(s - mean, 2);
    }
    var stdDev = Math.sqrt(varianceSum / totalPixels);

    // Clipping analysis
    var shadowClip = histogram[0] + histogram[1];
    var highlightClip = histogram[254] + histogram[255];
    var shadowClipPct = (shadowClip / totalPixels * 100).toFixed(2);
    var highlightClipPct = (highlightClip / totalPixels * 100).toFixed(2);

    // Exposure assessment
    var exposure = "Well exposed";
    if (mean < 85) exposure = "Underexposed";
    else if (mean > 170) exposure = "Overexposed";
    else if (stdDev < 40) exposure = "Low contrast";
    else if (stdDev > 75) exposure = "High contrast";

    var report = "=== HISTOGRAM ANALYSIS ===\n\n";
    report += "Total Pixels: " + formatNumber(totalPixels) + "\n\n";
    report += "--- STATISTICS ---\n";
    report += "Mean (average): " + mean.toFixed(1) + " / 255\n";
    report += "Median: " + median + " / 255\n";
    report += "Std Deviation: " + stdDev.toFixed(1) + "\n";
    report += "Min Value: " + min + "\n";
    report += "Max Value: " + max + "\n";
    report += "Dynamic Range: " + (max - min) + " levels\n\n";
    report += "--- CLIPPING ---\n";
    report += "Shadow clipping: " + shadowClipPct + "% (" + formatNumber(shadowClip) + " pixels)\n";
    report += "Highlight clipping: " + highlightClipPct + "% (" + formatNumber(highlightClip) + " pixels)\n\n";
    report += "--- ASSESSMENT ---\n";
    report += "Exposure: " + exposure + "\n";
    report += "Brightness: " + (mean < 100 ? "Dark" : mean > 155 ? "Bright" : "Neutral") + "\n";
    report += "Contrast: " + (stdDev < 40 ? "Low" : stdDev > 65 ? "High" : "Normal") + "\n";

    var dlg = new Window("dialog", "Histogram Analysis");
    dlg.add("edittext", [0, 0, 380, 320], report, { multiline: true, readonly: true });
    dlg.add("button", undefined, "Close", { name: "cancel" });
    dlg.show();

    function formatNumber(n) {
        var str = n.toString();
        var result = "";
        for (var i = str.length - 1, count = 0; i >= 0; i--, count++) {
            if (count > 0 && count % 3 === 0) result = "," + result;
            result = str.charAt(i) + result;
        }
        return result;
    }
})();
