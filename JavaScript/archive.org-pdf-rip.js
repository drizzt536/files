// archive.org-pdf-rip.js

/// DIRECTIONS:
	// fullscreen the document
	// make sure it is on the cover page
	// paste into the console
	// edit the settings if desired
	// run

/// ADVANCED SETTINGS

// MAX_TRIES = Infinity removes the cap. when the maximum number of tries are exhausted,
// an error is thrown, and resumePDF() is required to continue
const MAX_TRIES     =  15 // max wait time per page is MAX_TRIES*(TIMEOUT + TIMEOUT_WIDTH) ms
const TIMEOUT       = 500 // ms. lower is generally better
const TIMEOUT_WIDTH = 500 // ms. actual wait is uniform in [TIMEOUT, TIMEOUT + TIMEOUT_WIDTH] ms

const PDF_PPI       = 300 // pixels per inch
const COMPRESSION = {
	document: true, // true or false
	image: "FAST",  // "NONE", "FAST", "MEDIUM", or "SLOW".

	// fast is ~35 times smaller than none, but they get diminishing returns after that.
	// full document compression basically just saves gives a constant few bytes.
}

// probably a property of the website. true if the cover is page 0. false if it is page 1.
const ZERO_INDEXED = true

/// main code start

const START_IDX = ZERO_INDEXED ? 0 : 1
const nextPageButton     = document.querySelector("button.book_flip_next")
const prevPageButton     = document.querySelector("button.book_flip_prev") // unused
const pageNumberElement  = document.querySelector("span.BRcurrentpage")
var   previousPageNumber = null

// sanitize \/:*?"<>| from the name, as well as change % to %% so decodeURIComponent(filename) works.
// this sanitation is probably required in order to work on windows.
// TODO: consider trying to find the title and author from the page
const filename = "generated.pdf"
	.replaceAll("%", "%%")
	.replaceAll("\\", "%5C")
	.replaceAll("/", "%2F")
	.replaceAll(":", "%3A")
	.replaceAll("*", "%2A")
	.replaceAll("?", "%3F")
	.replaceAll("<", "%3C")
	.replaceAll(">", "%3E")
	.replaceAll("|", "%7C")

window.fullPDF = null

window.jspdf || await new Promise((res, rej) => {
	const s = document.createElement("script")
	s.src     = "https://unpkg.com/jspdf/dist/jspdf.umd.min.js"
	s.nonce   = document.querySelector("script[nonce]").nonce
	s.onload  = res
	s.onerror = rej

	document.head.append(s)
})

window.imgdld || await fetch("https://raw.githubusercontent.com/drizzt536/files/refs/heads/main/JavaScript/image-download.js")
	.then(r => r.text())
	.then(src => {
		const s = document.createElement("script")
		s.nonce = document.querySelector("script[nonce]").nonce
		s.textContent = src

		document.head.append(s)
	})

function randbelow(x) {
	const bx = BigInt(x)

	const limit = Number((1n << 64n) / bx * bx) // largest multiple of range that fits in 2^64
	const buf   = new Uint64Array(1)

	do crypto.getRandomValues(buf)
	while (buf[0] >= limit)

	return buf[0] % x
}

function canvasAtIndex(i) {
	const img = document.querySelector(`div[data-index="${i}"] > img`)

	if (img == null || !img.complete || img.naturalWidth < 1 || img.naturalHeight < 1)
		return null

	return imgdld.convertToCanvas(img)
}

function getPageNumber() {
	return Number( /\((\d+)\//.exec(pageNumberElement.textContent)[1] )
}

function addPage(pdf, canvas) {
	const
		// the dimensions should be the same for each page
		imageData = canvas.toDataURL("image/png"),
		width  = canvas.width  / PDF_PPI,
		height = canvas.height / PDF_PPI

	pdf ?
		// pdf already exists
		pdf.addPage([width, height], "p") :

		// create a new pdf
		pdf = new jspdf.jsPDF({
			orientation : "p",
			unit        : "in",
			compress    : COMPRESSION.document,
			format      : [width, height],
		})

	try {
		pdf.addImage({
			x: 0,
			y: 0,
			width,
			height,
			imageData,
			format: "PNG",
			compression: COMPRESSION.image,
		})
	}
	catch (e) {
		console.log("\t%cfailed", "color: red")
		window.failedPage = {e, canvas, imageData, width, height}
		throw e
	}

	return pdf
}

function createPDF() {
	const coverPage = canvasAtIndex(START_IDX)

	if (coverPage == null)
		throw Error`cover page not found. make sure you are on the cover page`

	return addPage(null, coverPage)
}

function retryAfter(n, i, nextPage=true, try_=1) {
	if (try_ > MAX_TRIES)
		throw Error(`failed to find page ${i}.`)

	if (nextPage) {
		previousPageNumber = getPageNumber()
		nextPageButton.click()
	}

	setTimeout(() =>
		getFullPDF(n, i, nextPage ? 1 : try_ + 1)
	, TIMEOUT + randbelow(TIMEOUT_WIDTH))
}

function downloadFullPDF(dst="generated.pdf") {
	if (window.fullPDF == null)
		throw Error`PDF has not been created. nothing can be saved`

	window.fullPDF.save(dst)
}

function getFullPDF(n=Infinity, i=START_IDX, try_=1) {
	// get the first `n+1` pages of the full pdf (stops after but includes index `n`)
	// `n == Infinity` gets all of them.

	if (getPageNumber() === previousPageNumber) {
		// there are no more pages. download the finished pdf.

		console.log("%cPDF copy is finished.\nDownload should begin shortly (2s).", "color: yellow")

		return setTimeout(() => downloadFullPDF(filename), 2000)
	}

	// there are more pages

	if (i === START_IDX) {
		console.log("processing canvas at index", i)
		window.fullPDF = createPDF()
		console.log("\tdone")

		// try the next page
		return retryAfter(n, i + 1)
	}

	// the index is higher than 0

	if (try_ === 1)
		console.log("processing canvas at index", i)

	const canvas = canvasAtIndex(i)

	if (canvas == null) {
		// retry the same page

		console.log(`\tcanvas not found (attempt ${try_})`)

		return retryAfter(n, i, false, try_)
	}

	// the page is loaded

	if (try_ > 1)
		console.log("\tcanvas found")

	addPage(window.fullPDF, canvas)
	console.log("\tdone")

	if (i === n) {
		console.log("page quota met")
		return
	}

	// the page quota has not been met.

	// try the next page
	retryAfter(n, i + 1)
}

function resumePDF(n=Infinity) {
	// resume the PDF at whatever page is currently visible. In case something breaks,
	// this should make it so it you don't have to start over from nothing.

	// some errors can cause the PDF to have a blank page or something at the end,
	// which means this can't rely on the number of PDF pages for the resume location.

	if (window.fullPDF == null)
		throw Error`can't resume. no PDF exists.`

	const page = getPageNumber()

	previousPageNumber = page - 1

	const expectedCount = ZERO_INDEXED ? page : previousPageNumber

	if (fullPDF.getNumberOfPages() < expectedCount)
		throw Error`PDF doesn't contain enough pages`

	var count // page count

	while ((count = fullPDF.getNumberOfPages()) > expectedCount) {
		console.log("removing page", count)
		fullPDF.deletePage(count)
	}

	getFullPDF(n, page)
}

getFullPDF()
