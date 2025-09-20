// content-script.js (MV3/MV2 content script)

/*
 * TODOs
 *  - Address can sometimes be wrong, ie cross street. Fallback could be using the name, borough, and zipcode. Example: Milk & Roses in Bkn
 *  - Chrome extension
 *  - Better looking icon instead of just a letter
 *  - Popup menu?
 */

/*
 * Parse a street address (as provided in google maps)
 * into the parts formatted as expected by the dataset.
 */
function parseStreet(address) {
    const directionMap = {
        N: "North",
        S: "South",
        E: "East",
        W: "West"
    };

    const streetTypeMap = {
        St: "Street",
        Ave: "Avenue",
        Rd: "Road",
        Blvd: "Boulevard",
        Ln: "Lane",
        Dr: "Drive",
        Ct: "Court",
        Pl: "Place",
        Ter: "Terrace"
    };

    const parts = address.trim().split(/\s+/);
    const buildingNumber = parts.shift();

    // Expand direction if it exists
    if (directionMap[parts[0]]) {
        parts[0] = directionMap[parts[0]];
    }

    // Expand street type if last part matches
    const lastIndex = parts.length - 1;
    if (parts[lastIndex]) {
        // Remove trailing period if present
        const normalizedLast = parts[lastIndex].replace(/\.$/, '');
        if (streetTypeMap[normalizedLast]) {
            parts[lastIndex] = streetTypeMap[normalizedLast];
        }
    }

    // Strip ordinal suffixes (st, nd, rd, th) from numbers
    parts.forEach((part, i) => {
        parts[i] = part.replace(/^(\d+)(st|nd|rd|th)$/i, "$1");
    });

    const street = parts.join(' ').toUpperCase();

    return { buildingNumber, street };
}


/*
 * Extract the NYC borough from a plus code
 *
 * Ex. "Plus code: P2CV+9Q Brooklyn, New York" -> "Brooklyn"
 */
function extractBorough(plusCode) {
    const boroughs = ["Brooklyn", "Queens", "Manhattan", "Bronx", "Staten Island"];

    // Clean up input: remove "Plus code:" and trim
    const cleaned = plusCode.replace(/^Plus code:\s*/i, "").trim();

    // Check against borough list (case-insensitive)
    for (const borough of boroughs) {
        const regex = new RegExp(`\\b${borough}\\b`, "i");
        if (regex.test(cleaned)) {
            return borough; // always return canonical case
        }
    }

    return "Manhattan"; // if no borough found
}

const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
            if (node.nodeType === 1 && node.matches?.('[role="main"]')) {
                /* Fetch restaurant name, full address, and plusCode from DOM */
                const name = node.getAttribute('aria-label').toUpperCase();
                const address = node.querySelector('[data-item-id="address"]').getAttribute('aria-label').replace(/^(Address: )/, '').trim();
                const plusCode = node.querySelector('[data-item-id="oloc"]').getAttribute('aria-label');

                /*
                 * Regex for a standard US address format.
                 * This separates string into 4 parts: 
                 *      1. Full Address
                 *      2. City
                 *      3. State
                 *      4. Zip
                 */
                const regex = /^(.+?),\s*([^,]+),\s*([A-Z]{2})\s*(\d{5}(?:-\d{4})?)$/i;
                const match = address.match(regex);
                const baseStreet = match[1].trim();
                const output = parseStreet(baseStreet);
                
                /*
                 * Translate each part to match the dataset
                 * 
                 * BUILDING = Building number
                 * STREET = Street (W 35th St -> WEST 35 STREET)
                 * ZIPCODE = zipcode
                 * BORO = Borough (taken from plusCode)
                 */
                const building = output.buildingNumber;
                const street = output.street;
                const zipcode = match[4].trim();
                const boro = extractBorough(plusCode);

                const normalizedStreet = street.trim().replace(/\s+/g, '').toUpperCase();

                /*
                 * Now that we have detailed street info, provide this to the API and fetch results. 
                 * Note that the name might be different from the one in google maps. Entries can be a bit fuzzy.
                 */

                $.ajax({
                    url: "https://data.cityofnewyork.us/resource/43nn-pn8j.json",
                    type: "GET",
                    data: {
                        "$limit" : 5,
                        "$$app_token" : "29mbqzpy8sviFFLtrhX8j77Zh",
                        "$order": "inspection_date DESC",
                        "$where": `REPLACE(UPPER(street), ' ', '') like '%${normalizedStreet}%'`,

                        // DBA, aka Doing Business As can be inaccurate sometimes, so let's exclude it for now.
                        // "dba": name,
                        "building": building,
                        "zipcode" : zipcode,
                        "boro" : boro
                    }
                }).done(function(data) {
                    console.log("Retrieved " + data.length + " records from the dataset.");
                    console.log(data);
                    if (data.length == 0)
                    {
                        // Throw an error then do some logging
                        console.error("Error! Didn't find any.");
                        console.error(building);
                        console.error(street);
                        console.error(zipcode);
                        console.error(boro);
                        return;
                    }
                    
                    var grade = data[0].grade;
                    var score = data[0].score;
                    var camis = data[0].camis; // Can be used to link directly to site. For ex 

                    if (grade == null || score == null)
                    {
                        for (var i = 1; i < data.length; i++)
                        {
                            grade = data[i].grade;
                            score = data[i].score;
                            camis = data[i].camis; // Shouldn't change but just to be safe
                        }
                    }

                    // Select the first H1
                    const h1 = document.querySelector("h1");

                    if (h1 && h1.parentElement) {
                        const parent = h1.parentElement;

                        // Make the parent a positioning context if it's not already
                        parent.style.position = parent.style.position || "relative";

                        // Create a div for the right-aligned link
                        const rightDiv = document.createElement("div");
                        rightDiv.style.position = "absolute";
                        rightDiv.style.top = "0";
                        rightDiv.style.right = "0";

                        // Optional: adjust vertical alignment based on H1 height
                        const h1Height = h1.offsetHeight;
                        rightDiv.style.height = h1Height + "px";
                        rightDiv.style.display = "flex";
                        rightDiv.style.alignItems = "center";

                        // Create the bold hyperlink
                        const link = document.createElement("a");
                        link.href = `https://a816-health.nyc.gov/ABCEatsRestaurants/#!/Search/${camis}`;
                        link.textContent = `${grade} (${score})`;
                        link.style.fontSize = "20px";
                        link.style.fontWeight = "bold";
                        link.style.textDecoration = "none";

                        switch (grade) {
                            case "A":
                                link.style.color = "green";
                                break;
                            case "B":
                                link.style.color = "orange";
                                break;
                            case "C":
                                link.style.color = "red";
                                break;
                            default:
                                link.style.color = "black";
                        }

                        /* Pending; but the scores they would receive based on the points.  */
                        if (link.style.color == "black")
                        {
                            if (score < 13)
                            {
                                link.style.color = "green";
                            }
                            else if (score < 27)
                            {
                                link.style.color = "orange";
                            }
                            else
                            {
                                link.style.color = "red";
                            }
                        }

                        rightDiv.appendChild(link);
                        parent.appendChild(rightDiv);
                    }


                }).fail(function(jqXHR, textStatus, errorThrown) {
                    console.error('Error:', textStatus, errorThrown, jqXHR.responseText);
                });
            }
        }
    }
});

observer.observe(document.body, {
  childList: true,
  subtree: true
});
