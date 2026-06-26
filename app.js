/*
 * TIFF Viewer & Converter
 * Decodes TIFF/TIF files in the browser (UTIF.js), renders pages to a canvas,
 * and converts/exports them to PNG, JPEG, or WebP. Fully client-side.
 */
(function () {
  "use strict";

  // ----- Application state -----
  /** @type {Array<{file: File, pageIndex: number, width: number, height: number, canvas: HTMLCanvasElement}>} */
  let pages = [];
  let activeIndex = -1;
  let zoom = 1;
  let fitMode = true;

  // ----- DOM references -----
  const $ = (id) => document.getElementById(id);
  const dropZone = $("dropZone");
  const fileInput = $("fileInput");
  const browseBtn = $("browseBtn");
  const workspace = $("workspace");
  const thumbList = $("thumbList");
  const clearBtn = $("clearBtn");
  const viewerCanvas = $("viewerCanvas");
  const canvasScroll = $("canvasScroll");
  const zoomLabel = $("zoomLabel");
  const metaInfo = $("metaInfo");
  const formatSelect = $("formatSelect");
  const qualityField = $("qualityField");
  const qualitySlider = $("qualitySlider");
  const qualityValue = $("qualityValue");
  const downloadCurrentBtn = $("downloadCurrentBtn");
  const downloadAllBtn = $("downloadAllBtn");
  const statusNote = $("statusNote");

  // ===================================================================
  //  File intake
  // ===================================================================
  browseBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    fileInput.click();
  });
  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", (e) => {
    handleFiles(e.target.files);
    fileInput.value = ""; // allow re-selecting the same file
  });

  ["dragenter", "dragover"].forEach((evt) =>
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add("dragging");
    })
  );
  ["dragleave", "drop"].forEach((evt) =>
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      if (evt === "dragleave" && dropZone.contains(e.relatedTarget)) return;
      dropZone.classList.remove("dragging");
    })
  );
  dropZone.addEventListener("drop", (e) => {
    if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
  });

  // Allow dropping anywhere on the page once a file is loaded.
  ["dragover", "drop"].forEach((evt) =>
    window.addEventListener(evt, (e) => {
      if (e.target === dropZone || dropZone.contains(e.target)) return;
      e.preventDefault();
      if (evt === "drop" && e.dataTransfer && e.dataTransfer.files) {
        handleFiles(e.dataTransfer.files);
      }
    })
  );

  async function handleFiles(fileList) {
    if (typeof UTIF === "undefined") {
      setStatus("TIFF decoder failed to load. Check your network connection and reload.", "error");
      return;
    }
    const files = Array.from(fileList).filter((f) =>
      /\.tiff?$/i.test(f.name) || f.type === "image/tiff"
    );
    if (!files.length) {
      setStatus("No TIFF files found in the selection.", "error");
      return;
    }

    setStatus(`Decoding ${files.length} file(s)…`);
    let added = 0;
    for (const file of files) {
      try {
        added += await decodeFile(file);
      } catch (err) {
        console.error(err);
        setStatus(`Could not read "${file.name}": ${err.message || err}`, "error");
      }
    }

    if (added > 0) {
      showWorkspace();
      renderThumbs();
      if (activeIndex === -1) selectPage(pages.length - added);
      setStatus(`Loaded ${added} page(s).`, "success");
    }
  }

  /** Decode one file into one-or-more page entries. Returns pages added. */
  async function decodeFile(file) {
    const buffer = await file.arrayBuffer();
    const ifds = UTIF.decode(buffer);
    if (!ifds || !ifds.length) throw new Error("no images found in file");

    let count = 0;
    ifds.forEach((ifd, idx) => {
      try {
        UTIF.decodeImage(buffer, ifd, ifds);
        const rgba = UTIF.toRGBA8(ifd);
        const w = ifd.width;
        const h = ifd.height;
        if (!w || !h) return;

        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        const imgData = ctx.createImageData(w, h);
        imgData.data.set(rgba);
        ctx.putImageData(imgData, 0, 0);

        pages.push({ file, pageIndex: idx, width: w, height: h, canvas });
        count++;
      } catch (err) {
        console.error(`page ${idx} of ${file.name} failed`, err);
      }
    });

    if (count === 0) throw new Error("no decodable pages");
    return count;
  }

  // ===================================================================
  //  Rendering: thumbnails + main viewer
  // ===================================================================
  function showWorkspace() {
    dropZone.classList.add("compact");
    workspace.hidden = false;
  }

  function renderThumbs() {
    thumbList.innerHTML = "";
    let lastFile = null;
    pages.forEach((page, i) => {
      if (page.file !== lastFile) {
        const label = document.createElement("li");
        label.className = "file-group-label";
        label.textContent = page.file.name;
        label.title = page.file.name;
        thumbList.appendChild(label);
        lastFile = page.file;
      }

      const li = document.createElement("li");
      li.className = "thumb-item" + (i === activeIndex ? " active" : "");
      li.dataset.index = String(i);

      const thumb = document.createElement("canvas");
      thumb.width = 48;
      thumb.height = 48;
      drawScaled(page.canvas, thumb);

      const meta = document.createElement("div");
      meta.className = "thumb-meta";
      const name = document.createElement("div");
      name.className = "thumb-name";
      name.textContent = pageLabel(page);
      const dims = document.createElement("div");
      dims.className = "thumb-dims";
      dims.textContent = `${page.width} × ${page.height}`;
      meta.append(name, dims);

      li.append(thumb, meta);
      li.addEventListener("click", () => selectPage(i));
      thumbList.appendChild(li);
    });
  }

  function pageLabel(page) {
    const total = pages.filter((p) => p.file === page.file).length;
    return total > 1 ? `Page ${page.pageIndex + 1}` : page.file.name;
  }

  /** Draw source canvas into a square thumbnail, preserving aspect ratio. */
  function drawScaled(src, dest) {
    const ctx = dest.getContext("2d");
    ctx.clearRect(0, 0, dest.width, dest.height);
    const scale = Math.min(dest.width / src.width, dest.height / src.height);
    const w = src.width * scale;
    const h = src.height * scale;
    ctx.drawImage(src, (dest.width - w) / 2, (dest.height - h) / 2, w, h);
  }

  function selectPage(index) {
    if (index < 0 || index >= pages.length) return;
    activeIndex = index;
    fitMode = true;
    renderThumbs();
    renderViewer();
    updateMeta();
    downloadCurrentBtn.disabled = false;
    downloadAllBtn.disabled = pages.length === 0;
    // Scroll active thumbnail into view
    const active = thumbList.querySelector(".thumb-item.active");
    if (active) active.scrollIntoView({ block: "nearest" });
  }

  function renderViewer() {
    const page = pages[activeIndex];
    if (!page) return;

    if (fitMode) zoom = computeFitZoom(page);

    const w = Math.round(page.width * zoom);
    const h = Math.round(page.height * zoom);
    viewerCanvas.width = w;
    viewerCanvas.height = h;
    const ctx = viewerCanvas.getContext("2d");
    ctx.imageSmoothingEnabled = zoom < 4; // crisp pixels when zoomed way in
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(page.canvas, 0, 0, w, h);

    zoomLabel.textContent = Math.round(zoom * 100) + "%";
  }

  function computeFitZoom(page) {
    const availW = canvasScroll.clientWidth - 40;
    const availH = canvasScroll.clientHeight - 40;
    if (availW <= 0 || availH <= 0) return 1;
    return Math.min(1, availW / page.width, availH / page.height) || 1;
  }

  function updateMeta() {
    const page = pages[activeIndex];
    if (!page) {
      metaInfo.textContent = "";
      return;
    }
    const sizeKB = (page.file.size / 1024).toFixed(0);
    metaInfo.textContent =
      `${page.file.name} · ${page.width}×${page.height}px · source ${sizeKB} KB`;
  }

  // ===================================================================
  //  Zoom controls
  // ===================================================================
  function setZoom(z) {
    fitMode = false;
    zoom = Math.min(16, Math.max(0.05, z));
    renderViewer();
  }
  $("zoomInBtn").addEventListener("click", () => setZoom(zoom * 1.25));
  $("zoomOutBtn").addEventListener("click", () => setZoom(zoom / 1.25));
  $("zoom100Btn").addEventListener("click", () => setZoom(1));
  $("zoomFitBtn").addEventListener("click", () => {
    fitMode = true;
    renderViewer();
  });

  // Ctrl/Cmd + wheel to zoom over the canvas
  canvasScroll.addEventListener("wheel", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    setZoom(zoom * (e.deltaY < 0 ? 1.1 : 0.9));
  }, { passive: false });

  // Keyboard navigation between pages
  window.addEventListener("keydown", (e) => {
    if (workspace.hidden) return;
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      selectPage(Math.min(pages.length - 1, activeIndex + 1));
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      selectPage(Math.max(0, activeIndex - 1));
    }
  });

  window.addEventListener("resize", () => {
    if (fitMode && activeIndex >= 0) renderViewer();
  });

  // ===================================================================
  //  Conversion & download
  // ===================================================================
  const pdfHint = $("pdfHint");
  formatSelect.addEventListener("change", updateFormatUI);
  function updateFormatUI() {
    const fmt = formatSelect.value;
    const isPdf = fmt === "application/pdf";
    // Quality applies to JPEG, WebP, and PDF (PDF embeds JPEG when quality < 1).
    qualityField.hidden = fmt === "image/png";
    pdfHint.hidden = !isPdf;
    downloadAllBtn.textContent = isPdf
      ? "Download all pages (one PDF)"
      : "Download all pages (.zip)";
  }
  qualitySlider.addEventListener("input", () => {
    qualityValue.textContent = parseFloat(qualitySlider.value).toFixed(2);
  });

  function extFor(mime) {
    return {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp",
      "application/pdf": "pdf",
    }[mime] || "png";
  }

  /** Return a canvas with the page flattened onto a white background (no alpha). */
  function flattenWhite(page) {
    const flat = document.createElement("canvas");
    flat.width = page.width;
    flat.height = page.height;
    const ctx = flat.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.drawImage(page.canvas, 0, 0);
    return flat;
  }

  function baseName(page) {
    const name = page.file.name.replace(/\.tiff?$/i, "");
    const total = pages.filter((p) => p.file === page.file).length;
    return total > 1 ? `${name}_p${page.pageIndex + 1}` : name;
  }

  /** Convert a single page canvas to a Blob in the chosen format. */
  function pageToBlob(page) {
    const mime = formatSelect.value;
    const quality = parseFloat(qualitySlider.value);
    // JPEG has no alpha — flatten transparency onto white.
    const source = mime === "image/jpeg" ? flattenWhite(page) : page.canvas;

    return new Promise((resolve, reject) => {
      source.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("conversion failed"))),
        mime,
        mime === "image/png" ? undefined : quality
      );
    });
  }

  /**
   * Build a PDF (Blob) from a list of pages, one image per PDF page sized to
   * the image. Images embed as JPEG at the chosen quality, or lossless PNG
   * when quality is maxed out.
   */
  function buildPdf(pageList) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      throw new Error("PDF library not loaded");
    }
    const { jsPDF } = window.jspdf;
    const quality = parseFloat(qualitySlider.value);
    const lossless = quality >= 0.999;
    let doc = null;

    pageList.forEach((page, i) => {
      const w = page.width;
      const h = page.height;
      // jsPDF normalizes page dimensions to the orientation, so it must be set
      // explicitly per page — otherwise landscape images get a portrait page.
      const orientation = w >= h ? "landscape" : "portrait";
      if (i === 0) {
        doc = new jsPDF({ orientation, unit: "px", format: [w, h], compress: true });
      } else {
        doc.addPage([w, h], orientation);
      }
      let dataUrl, fmt;
      if (lossless) {
        dataUrl = page.canvas.toDataURL("image/png");
        fmt = "PNG";
      } else {
        dataUrl = flattenWhite(page).toDataURL("image/jpeg", quality);
        fmt = "JPEG";
      }
      doc.addImage(dataUrl, fmt, 0, 0, w, h);
    });
    return doc.output("blob");
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  downloadCurrentBtn.addEventListener("click", async () => {
    const page = pages[activeIndex];
    if (!page) return;
    try {
      setStatus("Converting…");
      if (formatSelect.value === "application/pdf") {
        triggerDownload(buildPdf([page]), `${baseName(page)}.pdf`);
      } else {
        const blob = await pageToBlob(page);
        triggerDownload(blob, `${baseName(page)}.${extFor(formatSelect.value)}`);
      }
      setStatus("Downloaded.", "success");
    } catch (err) {
      console.error(err);
      setStatus("Conversion failed: " + (err.message || err), "error");
    }
  });

  downloadAllBtn.addEventListener("click", async () => {
    if (!pages.length) return;

    // PDF: combine every page into a single multi-page document.
    if (formatSelect.value === "application/pdf") {
      try {
        setStatus(`Building PDF from ${pages.length} page(s)…`);
        triggerDownload(buildPdf(pages), "tiff-export.pdf");
        setStatus(`Exported ${pages.length} page(s) to PDF.`, "success");
      } catch (err) {
        console.error(err);
        setStatus("PDF export failed: " + (err.message || err), "error");
      }
      return;
    }

    if (typeof JSZip === "undefined") {
      setStatus("Zip library unavailable — downloading pages individually instead.", "error");
      for (const page of pages) {
        const blob = await pageToBlob(page);
        triggerDownload(blob, `${baseName(page)}.${extFor(formatSelect.value)}`);
      }
      return;
    }
    try {
      setStatus(`Converting ${pages.length} page(s)…`);
      const zip = new JSZip();
      const ext = extFor(formatSelect.value);
      const used = {};
      for (const page of pages) {
        const blob = await pageToBlob(page);
        let name = `${baseName(page)}.${ext}`;
        // Avoid name collisions across files
        if (used[name] != null) {
          used[name]++;
          name = `${baseName(page)}_${used[name]}.${ext}`;
        } else {
          used[name] = 0;
        }
        zip.file(name, blob);
      }
      const out = await zip.generateAsync({ type: "blob" });
      triggerDownload(out, `tiff-export-${ext}.zip`);
      setStatus(`Exported ${pages.length} page(s) to zip.`, "success");
    } catch (err) {
      console.error(err);
      setStatus("Batch export failed: " + (err.message || err), "error");
    }
  });

  // ===================================================================
  //  Clear / reset
  // ===================================================================
  clearBtn.addEventListener("click", () => {
    pages = [];
    activeIndex = -1;
    thumbList.innerHTML = "";
    workspace.hidden = true;
    downloadCurrentBtn.disabled = true;
    downloadAllBtn.disabled = true;
    setStatus("");
  });

  // ===================================================================
  //  Status helper
  // ===================================================================
  let statusTimer = null;
  function setStatus(msg, kind) {
    statusNote.textContent = msg;
    statusNote.className = "status-note" + (kind ? " " + kind : "");
    if (statusTimer) clearTimeout(statusTimer);
    if (kind === "success" && msg) {
      statusTimer = setTimeout(() => {
        if (statusNote.textContent === msg) statusNote.textContent = "";
      }, 4000);
    }
  }
})();
