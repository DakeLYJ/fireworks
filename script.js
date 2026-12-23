'use strict';
console.clear();

// This is a prime example of what starts out as a simple project
// and snowballs way beyond its intended size. It's a little clunky
// reading/working on this single file, but here it is anyways :)

// Faster asset CDN for China / WeChat networks; falls back to same-origin files
const ASSET_CDN = 'https://cdn.jsdelivr.net/gh/dakelyj/fireworks@main/';
function loadWithFallback(img, cdnPath, localPath, ms, cb) {
	let done = false;
	function useLocal() { if (done) return; done = true; img.onerror = null; img.src = localPath; }
	img.onerror = useLocal;
	img.onload = function() { done = true; if (cb) cb(); };
	img.crossOrigin = 'anonymous';   // avoid canvas taint for CDN images
	img.src = cdnPath;
	setTimeout(function() { if (!img.complete) useLocal(); }, ms || 3500);
}
const IS_MOBILE = window.innerWidth <= 640;
const IS_DESKTOP = window.innerWidth > 800;
const IS_HEADER = IS_DESKTOP && window.innerHeight < 300;
// Detect high end devices. This will be a moving target.
const IS_HIGH_END_DEVICE = (() => {
	const hwConcurrency = navigator.hardwareConcurrency;
	if (!hwConcurrency) {
		return false;
	}
	// Large screens indicate a full size computer, which often have hyper threading these days.
	// So a quad core desktop machine has 8 cores. We'll place a higher min threshold there.
	const minCount = window.innerWidth <= 1024 ? 4 : 8;
	return hwConcurrency >= minCount;
})();
// Prevent canvases from getting too large on ridiculous screen sizes.
// 8K - can restrict this if needed
const MAX_WIDTH = 7680;
const MAX_HEIGHT = 4320;
const GRAVITY = 0.9; // Acceleration in px/s
let simSpeed = 1;

function getDefaultScaleFactor() {
	if (IS_MOBILE) return 0.9;
	if (IS_HEADER) return 0.75;
	return 1;
}

// Width/height values that take scale into account.
// USE THESE FOR DRAWING POSITIONS
let stageW, stageH;

// All quality globals will be overwritten and updated via `configDidUpdate`.
let quality = 1;
let isLowQuality = false;
let isNormalQuality = true;
let isHighQuality = false;

const QUALITY_LOW = 1;
const QUALITY_NORMAL = 2;
const QUALITY_HIGH = 3;

const SKY_LIGHT_NONE = 0;
const SKY_LIGHT_DIM = 1;
const SKY_LIGHT_NORMAL = 2;

const COLOR = {
	Red: '#ff0043',
	Green: '#14fc56',
	Blue: '#1e7fff',
	Purple: '#e60aff',
	Gold: '#ffbf36',
	White: '#ffffff',
	// Reference sheep palette
	Cream: '#f6ecdc',
	Brown: '#8a5a2b',
	EarPink: '#f3c9ce',
	Blush: '#ef8f9b',
	Nose: '#c96a2e',
	MouthRed: '#8e2331',
	Tongue: '#e8798a',
	ScarfRed: '#c03040',
	Maple: '#e04a1f',
	MapleDark: '#a03010',
	LeafYellow: '#f6c445',
	LeafOrange: '#e07820',
	LeafCream: '#f8e8c8',
	Vein: '#3a2a20',
	Stone: '#9aa4ad',
	Sky: '#7ec8e3'
};

// Special invisible color (not rendered, and therefore not in COLOR map)
const INVISIBLE = '_INVISIBLE_';

const PI_2 = Math.PI * 2;
const PI_HALF = Math.PI * 0.5;

// Stage.disableHighDPI = true;
const trailsStage = new Stage('trails-canvas');
const mainStage = new Stage('main-canvas');
const stages = [
	trailsStage,
	mainStage
];


// Simple state container; the source of truth.
const store = {
	_listeners: new Set(),
	_dispatch(prevState) {
		this._listeners.forEach(listener => listener(this.state, prevState))
	},
	
	state: {
		// will be unpaused in init()
		paused: true,
		soundEnabled: true,
		menuOpen: false,
		openHelpTopic: null,
		// Note that config values used for <select>s must be strings, unless manually converting values to strings
		// at render time, and parsing on change.
		config: {
			quality: String(IS_HIGH_END_DEVICE ? QUALITY_HIGH : QUALITY_NORMAL), // will be mirrored to a global variable named `quality` in `configDidUpdate`, for perf.
			shell: 'Random',
			size: IS_DESKTOP
				? '3' // Desktop default
				: IS_HEADER 
					? '1.2' // Profile header default (doesn't need to be an int)
					: '2', // Mobile default
			autoLaunch: true,
			finale: false,
			skyLighting: SKY_LIGHT_NORMAL + '',
			hideControls: IS_HEADER,
			longExposure: false,
			scaleFactor: getDefaultScaleFactor()
		}
	},
	
	setState(nextState) {
		const prevState = this.state;
		this.state = Object.assign({}, this.state, nextState);
		this._dispatch(prevState);
		this.persist();
	},
	
	subscribe(listener) {
		this._listeners.add(listener);
		return () => this._listeners.remove(listener);
	},
	
	// Load / persist select state to localStorage
	// Mutates state because `store.load()` should only be called once immediately after store is created, before any subscriptions.
	load() {
		const serializedData = localStorage.getItem('cm_fireworks_data');
		if (serializedData) {
			const {
				schemaVersion,
				data
			} = JSON.parse(serializedData);
			
			const config = this.state.config;
			switch(schemaVersion) {
				case '1.1':
					config.quality = data.quality;
					config.size = data.size;
					config.skyLighting = data.skyLighting;
					break;
				case '1.2':
					config.quality = data.quality;
					config.size = data.size;
					config.skyLighting = data.skyLighting;
					config.scaleFactor = data.scaleFactor;
					break;
				default:
					throw new Error('version switch should be exhaustive');
			}
			console.log(`Loaded config (schema version ${schemaVersion})`);
		}
		// Deprecated data format. Checked with care (it's not namespaced).
		else if (localStorage.getItem('schemaVersion') === '1') {
			let size;
			// Attempt to parse data, ignoring if there is an error.
			try {
				const sizeRaw = localStorage.getItem('configSize');
				size = typeof sizeRaw === 'string' && JSON.parse(sizeRaw);
			}
			catch(e) {
				console.log('Recovered from error parsing saved config:');
				console.error(e);
				return;
			}
			// Only restore validated values
			const sizeInt = parseInt(size, 10);
			if (sizeInt >= 0 && sizeInt <= 4) {
				this.state.config.size = String(sizeInt);
			}
		}
	},
	
	persist() {
		const config = this.state.config;
		localStorage.setItem('cm_fireworks_data', JSON.stringify({
			schemaVersion: '1.2',
			data: {
				quality: config.quality,
				size: config.size,
				skyLighting: config.skyLighting,
				scaleFactor: config.scaleFactor
			}
		}));
	}
};


if (!IS_HEADER) {
	store.load();
}

// Actions
// ---------

function togglePause(toggle) {
	const paused = store.state.paused;
	let newValue;
	if (typeof toggle === 'boolean') {
		newValue = toggle;
	} else {
		newValue = !paused;
	}

	if (paused !== newValue) {
		store.setState({ paused: newValue });
	}
}

function toggleSound(toggle) {
	if (typeof toggle === 'boolean') {
		store.setState({ soundEnabled: toggle });
	} else {
		store.setState({ soundEnabled: !store.state.soundEnabled });
	}
	// Speaker button also mutes/unmutes BGM
	if (window.__setBgmMuted) window.__setBgmMuted(!store.state.soundEnabled);
}

function toggleMenu(toggle) {
	if (typeof toggle === 'boolean') {
		store.setState({ menuOpen: toggle });
	} else {
		store.setState({ menuOpen: !store.state.menuOpen });
	}
}

function updateConfig(nextConfig) {
	nextConfig = nextConfig || getConfigFromDOM();
	store.setState({
		config: Object.assign({}, store.state.config, nextConfig)
	});
	
	configDidUpdate();
}

// Map config to various properties & apply side effects
function configDidUpdate() {
	const config = store.state.config;
	
	quality = qualitySelector();
	isLowQuality = quality === QUALITY_LOW;
	isNormalQuality = quality === QUALITY_NORMAL;
	isHighQuality = quality === QUALITY_HIGH;
	
	if (skyLightingSelector() === SKY_LIGHT_NONE) {
		appNodes.canvasContainer.style.backgroundColor = '#000';
	}
	
	Spark.drawWidth = quality === QUALITY_HIGH ? 0.75 : 1;
}

// Selectors
// -----------

const isRunning = (state=store.state) => !state.paused && !state.menuOpen;
// Whether user has enabled sound.
const soundEnabledSelector = (state=store.state) => state.soundEnabled;
// Whether any sounds are allowed, taking into account multiple factors.
const canPlaySoundSelector = (state=store.state) => isRunning(state) && soundEnabledSelector(state);
// Convert quality to number.
const qualitySelector = () => +store.state.config.quality;
const shellNameSelector = () => store.state.config.shell;
// Convert shell size to number.
const shellSizeSelector = () => +store.state.config.size;
const finaleSelector = () => store.state.config.finale;
const skyLightingSelector = () => +store.state.config.skyLighting;
const scaleFactorSelector = () => store.state.config.scaleFactor;



// Help Content
const helpContent = {
	shellType: {
		header: '烟花类型',
		body: '选择要发射的烟花类型。选择「随机」可获得各种烟花混合效果！'
	},
	shellSize: {
		header: '烟花大小',
		body: '烟花的尺寸，参考真实烟花弹规格。尺寸越大，爆炸范围越大、粒子越多、效果越复杂，但也更消耗性能。'
	},
	quality: {
		header: '画质',
		body: '整体图形质量。如果动画不流畅，请尝试降低画质。高画质会大幅增加火花渲染数量，可能导致卡顿。'
	},
	skyLighting: {
		header: '天空亮度',
		body: '烟花爆炸时照亮背景的效果。如果背景太亮，可尝试设为「暗」或「无」。'
	},
	scaleFactor: {
		header: '缩放比例',
		body: '调整所有烟花的缩放大小，相当于拉近或拉远视角。对于大尺寸烟花，可适当降低缩放比例，尤其在手机或平板上。'
	},
	autoLaunch: {
		header: '自动发射',
		body: '自动发射一系列烟花。坐下来欣赏表演，或关闭以完全手动控制。'
	},
	finaleMode: {
		header: '终章模式',
		body: '发射密集的烟花爆发。可能导致卡顿。需要开启「自动发射」。'
	},
	hideControls: {
		header: '隐藏控件',
		body: '隐藏屏幕顶部的半透明控件按钮。适合截图或更沉浸的体验。隐藏后仍可点击右上角重新打开菜单。'
	},
	longExposure: {
		header: '长曝光',
		body: '实验性效果，保留长时间的光迹拖尾，类似相机长时间曝光。'
	}
};

const nodeKeyToHelpKey = {
	shellTypeLabel: 'shellType',
	shellSizeLabel: 'shellSize',
	qualityLabel: 'quality',
	skyLightingLabel: 'skyLighting',
	scaleFactorLabel: 'scaleFactor',
	autoLaunchLabel: 'autoLaunch',
	finaleModeLabel: 'finaleMode',
	hideControlsLabel: 'hideControls',
	longExposureLabel: 'longExposure'
};


// Render app UI / keep in sync with state
const appNodes = {
	stageContainer: '.stage-container',
	canvasContainer: '.canvas-container',
	controls: '.controls',
	menu: '.menu',
	menuInnerWrap: '.menu__inner-wrap',
	pauseBtn: '.pause-btn',
	pauseBtnSVG: '.pause-btn use',
	soundBtn: '.sound-btn',
	soundBtnSVG: '.sound-btn use',
	shellType: '.shell-type',
	shellTypeLabel: '.shell-type-label',
	shellSize: '.shell-size',
	shellSizeLabel: '.shell-size-label',
	quality: '.quality-ui',
	qualityLabel: '.quality-ui-label',
	skyLighting: '.sky-lighting',
	skyLightingLabel: '.sky-lighting-label',
	scaleFactor: '.scaleFactor',
	scaleFactorLabel: '.scaleFactor-label',
	autoLaunch: '.auto-launch',
	autoLaunchLabel: '.auto-launch-label',
	finaleModeFormOption: '.form-option--finale-mode',
	finaleMode: '.finale-mode',
	finaleModeLabel: '.finale-mode-label',
	hideControls: '.hide-controls',
	hideControlsLabel: '.hide-controls-label',
	longExposure: '.long-exposure',
	longExposureLabel: '.long-exposure-label',
	
	// Help UI
	helpModal: '.help-modal',
	helpModalOverlay: '.help-modal__overlay',
	helpModalHeader: '.help-modal__header',
	helpModalBody: '.help-modal__body',
	helpModalCloseBtn: '.help-modal__close-btn'
};

// Convert appNodes selectors to dom nodes
Object.keys(appNodes).forEach(key => {
	appNodes[key] = document.querySelector(appNodes[key]);
});


// First render is called in init()
function renderApp(state) {
	const pauseBtnIcon = `#icon-${state.paused ? 'play' : 'pause'}`;
	const soundBtnIcon = `#icon-sound-${soundEnabledSelector() ? 'on' : 'off'}`;
	appNodes.pauseBtnSVG.setAttribute('href', pauseBtnIcon);
	appNodes.pauseBtnSVG.setAttribute('xlink:href', pauseBtnIcon);
	appNodes.soundBtnSVG.setAttribute('href', soundBtnIcon);
	appNodes.soundBtnSVG.setAttribute('xlink:href', soundBtnIcon);
	appNodes.controls.classList.toggle('hide', state.menuOpen || state.config.hideControls);
	appNodes.canvasContainer.classList.toggle('blur', state.menuOpen);
	appNodes.menu.classList.toggle('hide', !state.menuOpen);
	appNodes.finaleModeFormOption.style.opacity = state.config.autoLaunch ? 1 : 0.32;
	
	appNodes.quality.value = state.config.quality;
	appNodes.shellType.value = state.config.shell;
	appNodes.shellSize.value = state.config.size;
	appNodes.autoLaunch.checked = state.config.autoLaunch;
	appNodes.finaleMode.checked = state.config.finale;
	appNodes.skyLighting.value = state.config.skyLighting;
	appNodes.hideControls.checked = state.config.hideControls;
	appNodes.longExposure.checked = state.config.longExposure;
	appNodes.scaleFactor.value = state.config.scaleFactor.toFixed(2);
	
	appNodes.menuInnerWrap.style.opacity = state.openHelpTopic ? 0.12 : 1;
	appNodes.helpModal.classList.toggle('active', !!state.openHelpTopic);
	if (state.openHelpTopic) {
		const { header, body } = helpContent[state.openHelpTopic];
		appNodes.helpModalHeader.textContent = header;
		appNodes.helpModalBody.textContent = body;
	}
}

store.subscribe(renderApp);

// Perform side effects on state changes
function handleStateChange(state, prevState) {
	const canPlaySound = canPlaySoundSelector(state);
	const canPlaySoundPrev = canPlaySoundSelector(prevState);
	
	if (canPlaySound !== canPlaySoundPrev) {
		if (canPlaySound) {
			soundManager.resumeAll();
		} else {
			soundManager.pauseAll();
		}
	}
}

store.subscribe(handleStateChange);


function getConfigFromDOM() {
	return {
		quality: appNodes.quality.value,
		shell: appNodes.shellType.value,
		size: appNodes.shellSize.value,
		autoLaunch: appNodes.autoLaunch.checked,
		finale: appNodes.finaleMode.checked,
		skyLighting: appNodes.skyLighting.value,
		longExposure: appNodes.longExposure.checked,
		hideControls: appNodes.hideControls.checked,
		// Store value as number.
		scaleFactor: parseFloat(appNodes.scaleFactor.value)
	};
};

const updateConfigNoEvent = () => updateConfig();
appNodes.quality.addEventListener('input', updateConfigNoEvent);
appNodes.shellType.addEventListener('input', updateConfigNoEvent);
appNodes.shellSize.addEventListener('input', updateConfigNoEvent);
appNodes.autoLaunch.addEventListener('click', () => setTimeout(updateConfig, 0));
appNodes.finaleMode.addEventListener('click', () => setTimeout(updateConfig, 0));
appNodes.skyLighting.addEventListener('input', updateConfigNoEvent);
appNodes.longExposure.addEventListener('click', () => setTimeout(updateConfig, 0));
appNodes.hideControls.addEventListener('click', () => setTimeout(updateConfig, 0));
// Changing scaleFactor requires triggering resize handling code as well.
appNodes.scaleFactor.addEventListener('input', () => {
	updateConfig();
	handleResize();
});

Object.keys(nodeKeyToHelpKey).forEach(nodeKey => {
	const helpKey = nodeKeyToHelpKey[nodeKey];
	appNodes[nodeKey].addEventListener('click', () => {
		store.setState({ openHelpTopic: helpKey });
	});
});

appNodes.helpModalCloseBtn.addEventListener('click', () => {
	store.setState({ openHelpTopic: null });
});

appNodes.helpModalOverlay.addEventListener('click', () => {
	store.setState({ openHelpTopic: null });
});



// Constant derivations
const COLOR_NAMES = Object.keys(COLOR);
const COLOR_CODES = COLOR_NAMES.map(colorName => COLOR[colorName]);
// Invisible stars need an indentifier, even through they won't be rendered - physics still apply.
const COLOR_CODES_W_INVIS = [...COLOR_CODES, INVISIBLE];
// Map of color codes to their index in the array. Useful for quickly determining if a color has already been updated in a loop.
const COLOR_CODE_INDEXES = COLOR_CODES_W_INVIS.reduce((obj, code, i) => {
	obj[code] = i;
	return obj;
}, {});
// Tuples is a map keys by color codes (hex) with values of { r, g, b } tuples (still just objects).
const COLOR_TUPLES = {};
COLOR_CODES.forEach(hex => {
	COLOR_TUPLES[hex] = {
		r: parseInt(hex.substr(1, 2), 16),
		g: parseInt(hex.substr(3, 2), 16),
		b: parseInt(hex.substr(5, 2), 16),
	};
});

// Get a random color.
function randomColorSimple() {
	return COLOR_CODES[Math.random() * COLOR_CODES.length | 0];
}

// Get a random color, with some customization options available.
let lastColor;
function randomColor(options) {
	const notSame = options && options.notSame;
	const notColor = options && options.notColor;
	const limitWhite = options && options.limitWhite;
	let color = randomColorSimple();
	
	// limit the amount of white chosen randomly
	if (limitWhite && color === COLOR.White && Math.random() < 0.6) {
		color = randomColorSimple();
	}
	
	if (notSame) {
		while (color === lastColor) {
			color = randomColorSimple();
		}
	}
	else if (notColor) {
		while (color === notColor) {
			color = randomColorSimple();
		}
	}
	
	lastColor = color;
	return color;
}

function whiteOrGold() {
	return Math.random() < 0.5 ? COLOR.Gold : COLOR.White;
}


// Shell helpers
function makePistilColor(shellColor) {
	return (shellColor === COLOR.White || shellColor === COLOR.Gold) ? randomColor({ notColor: shellColor }) : whiteOrGold();
}

// Unique shell types
const crysanthemumShell = (size=1) => {
	const glitter = Math.random() < 0.25;
	const singleColor = Math.random() < 0.72;
	const color = singleColor ? randomColor({ limitWhite: true }) : [randomColor(), randomColor({ notSame: true })];
	const pistil = singleColor && Math.random() < 0.42;
	const pistilColor = pistil && makePistilColor(color);
	const secondColor = singleColor && (Math.random() < 0.2 || color === COLOR.White) ? pistilColor || randomColor({ notColor: color, limitWhite: true }) : null;
	const streamers = !pistil && color !== COLOR.White && Math.random() < 0.42;
	let starDensity = glitter ? 1.1 : 1.25;
	if (isLowQuality) starDensity *= 0.8;
	if (isHighQuality) starDensity = 1.2;
	return {
		shellSize: size,
		spreadSize: 300 + size * 100,
		starLife: 900 + size * 200,
		starDensity,
		color,
		secondColor,
		glitter: glitter ? 'light' : '',
		glitterColor: whiteOrGold(),
		pistil,
		pistilColor,
		streamers
	};
};


const ghostShell = (size=1) => {
	// Extend crysanthemum shell
	const shell = crysanthemumShell(size);
	// Ghost effect can be fast, so extend star life
	shell.starLife *= 1.5;
	// Ensure we always have a single color other than white
	let ghostColor = randomColor({ notColor: COLOR.White });
	// Always use streamers, and sometimes a pistil
	shell.streamers = true;
	const pistil = Math.random() < 0.42;
	const pistilColor = pistil && makePistilColor(ghostColor);
	// Ghost effect - transition from invisible to chosen color
	shell.color = INVISIBLE;
	shell.secondColor = ghostColor;
	// We don't want glitter to be spewed by invisible stars, and we don't currently
	// have a way to transition glitter state. So we'll disable it.
	shell.glitter = '';
	
	return shell;
};


const strobeShell = (size=1) => {
	const color = randomColor({ limitWhite: true });
	return {
		shellSize: size,
		spreadSize: 280 + size * 92,
		starLife: 1100 + size * 200,
		starLifeVariation: 0.40,
		starDensity: 1.1,
		color,
		glitter: 'light',
		glitterColor: COLOR.White,
		strobe: true,
		strobeColor: Math.random() < 0.5 ? COLOR.White : null,
		pistil: Math.random() < 0.5,
		pistilColor: makePistilColor(color)
	};
};


const palmShell = (size=1) => {
	const color = randomColor();
	const thick = Math.random() < 0.5;
	return {
		shellSize: size,
		color,
		spreadSize: 250 + size * 75,
		starDensity: thick ? 0.15 : 0.4,
		starLife: 1800 + size * 200,
		glitter: thick ? 'thick' : 'heavy'
	};
};

const ringShell = (size=1) => {
	const color = randomColor();
	const pistil = Math.random() < 0.75;
	return {
		shellSize: size,
		ring: true,
		color,
		spreadSize: 300 + size * 100,
		starLife: 900 + size * 200,
		starCount: 2.2 * PI_2 * (size+1),
		pistil,
		pistilColor: makePistilColor(color),
		glitter: !pistil ? 'light' : '',
		glitterColor: color === COLOR.Gold ? COLOR.Gold : COLOR.White,
		streamers: Math.random() < 0.3
	};
	// return Object.assign({}, defaultShell, config);
};

const crossetteShell = (size=1) => {
	const color = randomColor({ limitWhite: true });
	return {
		shellSize: size,
		spreadSize: 300 + size * 100,
		starLife: 750 + size * 160,
		starLifeVariation: 0.4,
		starDensity: 0.85,
		color,
		crossette: true,
		pistil: Math.random() < 0.5,
		pistilColor: makePistilColor(color)
	};
};

const floralShell = (size=1) => ({
	shellSize: size,
	spreadSize: 300 + size * 120,
	starDensity: 0.12,
	starLife: 500 + size * 50,
	starLifeVariation: 0.5,
	color: Math.random() < 0.65 ? 'random' : (Math.random() < 0.15 ? randomColor() : [randomColor(), randomColor({ notSame: true })]),
	floral: true
});

const fallingLeavesShell = (size=1) => ({
	shellSize: size,
	color: INVISIBLE,
	spreadSize: 300 + size * 120,
	starDensity: 0.12,
	starLife: 500 + size * 50,
	starLifeVariation: 0.5,
	glitter: 'medium',
	glitterColor: COLOR.Gold,
	fallingLeaves: true
});

const willowShell = (size=1) => ({
	shellSize: size,
	spreadSize: 300 + size * 100,
	starDensity: 0.6,
	starLife: 3000 + size * 300,
	glitter: 'willow',
	glitterColor: COLOR.Gold,
	color: INVISIBLE
});

const crackleShell = (size=1) => {
	// favor gold
	const color = Math.random() < 0.75 ? COLOR.Gold : randomColor();
	return {
		shellSize: size,
		spreadSize: 380 + size * 75,
		starDensity: isLowQuality ? 0.65 : 1,
		starLife: 600 + size * 100,
		starLifeVariation: 0.32,
		glitter: 'light',
		glitterColor: COLOR.Gold,
		color,
		crackle: true,
		pistil: Math.random() < 0.65,
		pistilColor: makePistilColor(color)
	};
};

const horsetailShell = (size=1) => {
	const color = randomColor();
	return {
		shellSize: size,
		horsetail: true,
		color,
		spreadSize: 250 + size * 38,
		starDensity: 0.9,
		starLife: 2500 + size * 300,
		glitter: 'medium',
		glitterColor: Math.random() < 0.5 ? whiteOrGold() : color,
		// Add strobe effect to white horsetails, to make them more interesting
		strobe: color === COLOR.White
	};
};

function randomShellName() {
	return Math.random() < 0.5 ? 'Crysanthemum' : shellNames[(Math.random() * (shellNames.length - 1) + 1) | 0 ];
}

function randomShell(size) {
	// Special selection for codepen header.
	if (IS_HEADER) return randomFastShell()(size);
	// Normal operation
	return shellTypes[randomShellName()](size);
}

function shellFromConfig(size) {
	return shellTypes[shellNameSelector()](size);
}

// Get a random shell, not including processing intensive varients
// Note this is only random when "Random" shell is selected in config.
// Also, this does not create the shell, only returns the factory function.
const fastShellBlacklist = ['Falling Leaves', 'Floral', 'Willow'];
function randomFastShell() {
	const isRandom = shellNameSelector() === 'Random';
	let shellName = isRandom ? randomShellName() : shellNameSelector();
	if (isRandom) {
		while (fastShellBlacklist.includes(shellName)) {
			shellName = randomShellName();
		}
	}
	return shellTypes[shellName];
}


const shellTypes = {
	'Random': randomShell,
	'Crackle': crackleShell,
	'Crossette': crossetteShell,
	'Crysanthemum': crysanthemumShell,
	'Falling Leaves': fallingLeavesShell,
	'Floral': floralShell,
	'Ghost': ghostShell,
	'Horse Tail': horsetailShell,
	'Palm': palmShell,
	'Ring': ringShell,
	'Strobe': strobeShell,
	'Willow': willowShell
};

const shellNames = Object.keys(shellTypes);

// Chinese display names for shell types
const shellNamesCN = {
	'Random': '随机',
	'Crackle': '爆裂',
	'Crossette': '十字',
	'Crysanthemum': '菊花',
	'Falling Leaves': '落叶',
	'Floral': '花型',
	'Ghost': '幽灵',
	'Horse Tail': '马尾',
	'Palm': '棕榈',
	'Ring': '圆环',
	'Strobe': '频闪',
	'Willow': '垂柳'
};

function init() {
	// Remove loading state
	document.querySelector('.loading-init').remove();
	appNodes.stageContainer.classList.remove('remove');
	
	// Populate dropdowns
	function setOptionsForSelect(node, options) {
		node.innerHTML = options.reduce((acc, opt) => acc += `<option value="${opt.value}">${opt.label}</option>`, '');
	}

	// shell type
	let options = '';
	shellNames.forEach(opt => options += `<option value="${opt}">${shellNamesCN[opt] || opt}</option>`);
	appNodes.shellType.innerHTML = options;
	// shell size
	options = '';
	['3"', '4"', '6"', '8"', '12"', '16"'].forEach((opt, i) => options += `<option value="${i}">${opt}</option>`);
	appNodes.shellSize.innerHTML = options;
	
	setOptionsForSelect(appNodes.quality, [
		{ label: '低', value: QUALITY_LOW },
		{ label: '普通', value: QUALITY_NORMAL },
		{ label: '高', value: QUALITY_HIGH }
	]);
	
	setOptionsForSelect(appNodes.skyLighting, [
		{ label: '无', value: SKY_LIGHT_NONE },
		{ label: '暗', value: SKY_LIGHT_DIM },
		{ label: '普通', value: SKY_LIGHT_NORMAL }
	]);
	
	// 0.9 is mobile default
	setOptionsForSelect(
		appNodes.scaleFactor,
		[0.5, 0.62, 0.75, 0.9, 1.0, 1.5, 2.0]
		.map(value => ({ value: value.toFixed(2), label: `${value*100}%` }))
	);
	
	// Wait for fonts to load before starting (needed for shape rendering)
	document.fonts.ready.then(() => {
		// Begin simulation
		togglePause(false);
	});
	
	// initial render
	renderApp(store.state);
	
	// Apply initial config
	configDidUpdate();
}


function fitShellPositionInBoundsH(position) {
	const edge = 0.18;
	return (1 - edge*2) * position + edge;
}

function fitShellPositionInBoundsV(position) {
	return position * 0.75;
}

function getRandomShellPositionH() {
	return fitShellPositionInBoundsH(Math.random());
}

function getRandomShellPositionV() {
	return fitShellPositionInBoundsV(Math.random());
}

function getRandomShellSize() {
	const baseSize = shellSizeSelector();
	const maxVariance = Math.min(2.5, baseSize);
	const variance = Math.random() * maxVariance;
	const size = baseSize - variance;
	const height = maxVariance === 0 ? Math.random() : 1 - (variance / maxVariance);
	const centerOffset = Math.random() * (1 - height * 0.65) * 0.5;
	const x = Math.random() < 0.5 ? 0.5 - centerOffset : 0.5 + centerOffset;
	return {
		size,
		x: fitShellPositionInBoundsH(x),
		height: fitShellPositionInBoundsV(height)
	};
}


// Launches a shell from a user pointer event, based on state.config
function launchShellFromConfig(event) {
	const shell = new Shell(shellFromConfig(shellSizeSelector()));
	const w = mainStage.width;
	const h = mainStage.height;
	
	shell.launch(
		event ? event.x / w : getRandomShellPositionH(),
		event ? 1 - event.y / h : getRandomShellPositionV()
	);
}


// Sequences
// -----------

function seqRandomShell() {
	const size = getRandomShellSize();
	const shell = new Shell(shellFromConfig(size.size));
	shell.launch(size.x, size.height);
	
	let extraDelay = shell.starLife;
	if (shell.fallingLeaves) {
		extraDelay = 4600;
	}
	
	return 900 + Math.random() * 600 + extraDelay;
}

function seqRandomFastShell() {
	const shellType = randomFastShell();
	const size = getRandomShellSize();
	const shell = new Shell(shellType(size.size));
	shell.launch(size.x, size.height);
	
	let extraDelay = shell.starLife;
	
	return 900 + Math.random() * 600 + extraDelay;
}

function seqTwoRandom() {
	const size1 = getRandomShellSize();
	const size2 = getRandomShellSize();
	const shell1 = new Shell(shellFromConfig(size1.size));
	const shell2 = new Shell(shellFromConfig(size2.size));
	const leftOffset = Math.random() * 0.2 - 0.1;
	const rightOffset = Math.random() * 0.2 - 0.1;
	shell1.launch(0.3 + leftOffset, size1.height);
	setTimeout(() => {
		shell2.launch(0.7 + rightOffset, size2.height);
	}, 100);
	
	let extraDelay = Math.max(shell1.starLife, shell2.starLife);
	if (shell1.fallingLeaves || shell2.fallingLeaves) {
		extraDelay = 4600;
	}
	
	return 900 + Math.random() * 600 + extraDelay;
}

function seqTriple() {
	const shellType = randomFastShell();
	const baseSize = shellSizeSelector();
	const smallSize = Math.max(0, baseSize - 1.25);
	
	const offset = Math.random() * 0.08 - 0.04;
	const shell1 = new Shell(shellType(baseSize));
	shell1.launch(0.5 + offset, 0.7);
	
	const leftDelay = 1000 + Math.random() * 400;
	const rightDelay = 1000 + Math.random() * 400;
	
	setTimeout(() => {
		const offset = Math.random() * 0.08 - 0.04;
		const shell2 = new Shell(shellType(smallSize));
		shell2.launch(0.2 + offset, 0.1);
	}, leftDelay);
	
	setTimeout(() => {
		const offset = Math.random() * 0.08 - 0.04;
		const shell3 = new Shell(shellType(smallSize));
		shell3.launch(0.8 + offset, 0.1);
	}, rightDelay);
	
	return 4000;
}

function seqPyramid() {
	const barrageCountHalf = IS_DESKTOP ? 7 : 4;
	const largeSize = shellSizeSelector();
	const smallSize = Math.max(0, largeSize - 3);
	const randomMainShell = Math.random() < 0.78 ? crysanthemumShell : ringShell;
	const randomSpecialShell = randomShell;

	function launchShell(x, useSpecial) {
		const isRandom = shellNameSelector() === 'Random';
		let shellType = isRandom
			? useSpecial ? randomSpecialShell : randomMainShell
			: shellTypes[shellNameSelector()];
		const shell = new Shell(shellType(useSpecial ? largeSize : smallSize));
		const height = x <= 0.5 ? x / 0.5 : (1 - x) / 0.5;
		shell.launch(x, useSpecial ? 0.75 : height * 0.42);
	}
	
	let count = 0;
	let delay = 0;
	while(count <= barrageCountHalf) {
		if (count === barrageCountHalf) {
			setTimeout(() => {
				launchShell(0.5, true);
			}, delay);
		} else {
			const offset = count / barrageCountHalf * 0.5;
			const delayOffset = Math.random() * 30 + 30;
			setTimeout(() => {
				launchShell(offset, false);
			}, delay);
			setTimeout(() => {
				launchShell(1 - offset, false);
			}, delay + delayOffset);
		}
		
		count++;
		delay += 200;
	}
	
	return 3400 + barrageCountHalf * 250;
}

function seqSmallBarrage() {
	seqSmallBarrage.lastCalled = Date.now();
	const barrageCount = IS_DESKTOP ? 11 : 5;
	const specialIndex = IS_DESKTOP ? 3 : 1;
	const shellSize = Math.max(0, shellSizeSelector() - 2);
	const randomMainShell = Math.random() < 0.78 ? crysanthemumShell : ringShell;
	const randomSpecialShell = randomFastShell();
	
	// (cos(x*5蟺+0.5蟺)+1)/2 is a custom wave bounded by 0 and 1 used to set varying launch heights
	function launchShell(x, useSpecial) {
		const isRandom = shellNameSelector() === 'Random';
		let shellType = isRandom
			? useSpecial ? randomSpecialShell : randomMainShell
			: shellTypes[shellNameSelector()];
		const shell = new Shell(shellType(shellSize));
		const height = (Math.cos(x*5*Math.PI + PI_HALF) + 1) / 2;
		shell.launch(x, height * 0.75);
	}
	
	let count = 0;
	let delay = 0;
	while(count < barrageCount) {
		if (count === 0) {
			launchShell(0.5, false)
			count += 1;
		}
		else {
			const offset = (count + 1) / barrageCount / 2;
			const delayOffset = Math.random() * 30 + 30;
			const useSpecial = count === specialIndex;
			setTimeout(() => {
				launchShell(0.5 + offset, useSpecial);
			}, delay);
			setTimeout(() => {
				launchShell(0.5 - offset, useSpecial);
			}, delay + delayOffset);
			count += 2;
		}
		delay += 200;
	}
	
	return 3400 + barrageCount * 120;
}
seqSmallBarrage.cooldown = 15000;
seqSmallBarrage.lastCalled = Date.now();


// ===== Shape Fireworks: Text & Emoji Rendering =====

// Render text/emoji to an offscreen canvas and extract pixel positions
function getShapePixels(content, fontSize, fontFamily, step, weight) {
	const canvas = document.createElement('canvas');
	const ctx = canvas.getContext('2d');
	const wt = weight || 'bold';
	const fontStr = fontFamily ? `${wt} ${fontSize}px ${fontFamily}` : `${wt} ${fontSize}px "Russo One", "Microsoft YaHei", sans-serif`;
	ctx.font = fontStr;
	const metrics = ctx.measureText(content);
	const pad = 20;
	canvas.width = Math.max(1, Math.ceil(metrics.width) + pad * 2);
	canvas.height = Math.ceil(fontSize * 1.5);
	ctx.font = fontStr;
	ctx.fillStyle = '#fff';
	ctx.textBaseline = 'middle';
	ctx.fillText(content, pad, canvas.height / 2);
	// Extra stroke to fatten glyphs (cuter, bolder) — skip on mobile to stay legible
	if (!IS_MOBILE) {
		ctx.strokeStyle = '#fff';
		ctx.lineJoin = 'round';
		ctx.lineWidth = fontSize * 0.06;
		ctx.strokeText(content, pad, canvas.height / 2);
	}

	const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const pixels = [];
	const s = step || (IS_DESKTOP ? 4 : 5);
	for (let y = 0; y < canvas.height; y += s) {
		for (let x = 0; x < canvas.width; x += s) {
			const idx = (y * canvas.width + x) * 4;
			if (imageData.data[idx] > 128) {
				pixels.push([x / canvas.width, y / canvas.height]);
			}
		}
	}
	pixels.aspect = canvas.height / canvas.width;   // preserve glyph aspect on all screens
	return pixels;
}

// Launch a shape — ONE shell PER CHARACTER rises and bursts into that character
function launchShape(content, options) {
	options = options || {};
	const fontSize = options.fontSize || (IS_DESKTOP ? 200 : 120);
	const fontFamily = options.fontFamily || '"Arial Black", "Impact", Arial, sans-serif';
	const perChar = options.perChar || (IS_DESKTOP ? 500 : 250);
	const colorMode = options.colorMode || 'gold';
	const centerY = options.centerY || 0.42;
	const widthScale = options.widthScale || 0.8;
	const heightScale = options.heightScale || 0.55;
	const stagger = options.stagger || 300;

	const chars = Array.from(content);
	const n = chars.length;
	const w = stageW;
	const h = stageH;
	const cycleColors = [COLOR.Gold, COLOR.White];

	chars.forEach(function(ch, i) {
		// 2D grid sampling (step) gives uniform coverage without diagonal aliasing
		const pixels = getShapePixels(ch, fontSize, fontFamily, (options.step || 4) + (IS_MOBILE ? 2 : 0), options.weight);

		// Safety cap only: random subsample (avoids diagonal moire of stride)
		let pts = pixels;
		if (pixels.length > perChar) {
			const idx = [];
			for (let k = 0; k < pixels.length; k++) idx.push(k);
			for (let k = idx.length - 1; k > 0; k--) {
				const j = Math.floor(Math.random() * (k + 1));
				const t = idx[k]; idx[k] = idx[j]; idx[j] = t;
			}
			pts = idx.slice(0, perChar).map(k => pixels[k]);
		}

		// This character's horizontal slot; preserve glyph aspect (no stretch on mobile)
		const charCenter = 0.5 + (i - (n - 1) / 2) * (widthScale / n);
		const aspect = pixels.aspect || 1.5;
		let charW = (widthScale / n) * 0.92 * w;
		let charH = charW * aspect;
		const maxH = heightScale * h;
		if (charH > maxH) { charH = maxH; charW = charH / aspect; }

		const targets = pts.map(function(p, k) {
			const sx = charCenter * w + (p[0] - 0.5) * charW;
			const sy = centerY * h + (p[1] - 0.5) * charH;
			var c;
			if (colorMode === 'gold') c = COLOR.Gold;
			else if (colorMode === 'white') c = COLOR.White;
			else c = cycleColors[(i + k) % cycleColors.length];
			return { x: sx, y: sy, color: c };
		});

		// Stagger launches so each character explodes visibly in turn
		setTimeout(function() {
			const cx = charCenter * w;
			const cy = centerY * h;
			const launchDistance = h - cy;
			const cometColor = colorMode === 'gold' ? COLOR.Gold : COLOR.White;

			// Comet flies straight up to burst point (~1.2s), then explodes
			const comet = Star.add(cx, h, cometColor, Math.PI, 0.01, 5000);
			comet.heavy = true;
			comet.noGravity = true;
			comet.sparkFreq = 32 / quality;
			comet.sparkLife = 320;
			comet.sparkLifeVariation = 3;
			comet.flyTarget = { x: cx, y: cy };
			comet.flySpeed = launchDistance / 70;
			comet.burstOnArrive = true;
			soundManager.playSound('lift');

			// Burst: radial explosion + particles fly out to form the character
			comet.onDeath = function() {
				BurstFlash.add(cx, cy, 70);
				soundManager.playSound('burst', 0.7);
				// Radial "boom" sparks — fast, short-lived, give the explosion feel
				const boomCount = 26;
				for (let b = 0; b < boomCount; b++) {
					const ang = (b / boomCount) * PI_2 + Math.random() * 0.3;
					const bs = Star.add(cx, cy, cometColor, ang,
						2.2 + Math.random() * 1.6, 700 + Math.random() * 500);
					bs.sparkFreq = 60;
					bs.sparkSpeed = 0.5;
					bs.sparkLife = 400;
					bs.sparkLifeVariation = 2;
					bs.sparkColor = cometColor;
					bs.sparkTimer = Math.random() * 60;
				}
				// Shape particles: start at burst center, fly to their outline position, freeze
				// Staggered fade: first char starts dissipating ~0.2s after last char appears
				const charLife = (n - 1 - i) * stagger + 1200 + i * 200 + (n === 1 ? 1500 : 0);
				targets.forEach(function(t) {
					const dx = t.x - cx;
					const dy = t.y - cy;
					const dist = Math.sqrt(dx*dx + dy*dy) || 1;
					const star = Star.add(
						cx, cy, t.color,
						Math.atan2(dy, dx),
						0.01,
						charLife + Math.random() * 200
					);
					star.noGravity = true;
					star.sparkFreq = 0;
					star.flyTarget = { x: t.x, y: t.y };
					star.flySpeed = dist / 22;   // arrive in ~22 frames (~0.4s)
				});
				soundManager.playSound('burstSmall');
			};
		}, i * stagger);
	});

	return n * stagger + 2600;
}

// Cute cartoon sheep hand-drawn with canvas in the EXACT reference colors
const sheepPixels = (function() {
	const S = 260;
	const c = document.createElement('canvas');
	c.width = S; c.height = S;
	const ctx = c.getContext('2d');
	ctx.lineCap = 'round';
	const P = COLOR;
	// thick brown ram horns (curled) top sides
	ctx.strokeStyle = P.Brown; ctx.lineWidth = 15;
	ctx.beginPath(); ctx.arc(58,48,26, Math.PI*0.75, Math.PI*2.05); ctx.stroke();
	ctx.beginPath(); ctx.arc(192,48,26, Math.PI*0.95, Math.PI*2.25); ctx.stroke();
	// pink ears sticking out sides
	ctx.fillStyle = P.EarPink;
	ctx.save(); ctx.translate(30,118); ctx.rotate(-0.3);
	ctx.beginPath(); ctx.ellipse(0,0,19,11,0,0,PI_2); ctx.fill(); ctx.restore();
	ctx.save(); ctx.translate(220,118); ctx.rotate(0.3);
	ctx.beginPath(); ctx.ellipse(0,0,19,11,0,0,PI_2); ctx.fill(); ctx.restore();
	// white wool CROWN on top only (does not cover face)
	ctx.fillStyle = P.White;
	[[125,46,32],[83,60,28],[167,60,28],[103,68,26],[147,68,26],[58,86,22],[192,86,22],[44,116,17],[206,116,17]].forEach(function(q) {
		ctx.beginPath(); ctx.arc(q[0], q[1], q[2], 0, PI_2); ctx.fill();
	});
	// BIG cream round face (drawn on top so it stays clear)
	ctx.fillStyle = P.Cream;
	ctx.beginPath(); ctx.arc(125,140,68,0,PI_2); ctx.fill();
	// thick happy closed eyes (brown arcs)
	ctx.strokeStyle = P.Brown; ctx.lineWidth = 8;
	ctx.beginPath(); ctx.arc(97,128,15, Math.PI, Math.PI*2); ctx.stroke();
	ctx.beginPath(); ctx.arc(153,128,15, Math.PI, Math.PI*2); ctx.stroke();
	// pink blush cheeks
	ctx.fillStyle = P.Blush;
	ctx.beginPath(); ctx.arc(76,154,13,0,PI_2); ctx.fill();
	ctx.beginPath(); ctx.arc(174,154,13,0,PI_2); ctx.fill();
	// orange nose
	ctx.fillStyle = P.Nose;
	ctx.beginPath(); ctx.moveTo(117,144); ctx.lineTo(133,144); ctx.lineTo(125,155); ctx.closePath(); ctx.fill();
	// HUGE open laughing mouth (dark red) + pink tongue
	ctx.fillStyle = P.MouthRed;
	ctx.beginPath(); ctx.ellipse(125,174,34,26,0,0,Math.PI); ctx.fill();
	ctx.fillStyle = P.Tongue;
	ctx.beginPath(); ctx.ellipse(125,190,18,11,0,0,Math.PI); ctx.fill();
	// white body below scarf
	ctx.fillStyle = P.White;
	ctx.beginPath(); ctx.ellipse(125,246,52,12,0,0,PI_2); ctx.fill();
	// red scarf band + hanging fringe
	ctx.fillStyle = P.ScarfRed;
	ctx.fillRect(56,210,138,26);
	ctx.fillRect(132,236,24,20);
	// brown peace-sign hands
	ctx.strokeStyle = P.Brown; ctx.lineWidth = 9;
	ctx.beginPath(); ctx.moveTo(28,182); ctx.lineTo(19,152); ctx.moveTo(28,182); ctx.lineTo(37,152); ctx.stroke();
	ctx.beginPath(); ctx.moveTo(222,182); ctx.lineTo(213,152); ctx.moveTo(222,182); ctx.lineTo(231,152); ctx.stroke();

	// Extract pixels, snapping anti-aliased edges to the nearest palette color
	const data = ctx.getImageData(0,0,S,S).data;
	const palette = COLOR_CODES.map(function(h) {
		return { hex: h, r: parseInt(h.slice(1,3),16), g: parseInt(h.slice(3,5),16), b: parseInt(h.slice(5,7),16) };
	});
	const pts = [];
	const step = 3;
	for (let y = 0; y < S; y += step) {
		for (let x = 0; x < S; x += step) {
			const idx = (y*S + x)*4;
			if (data[idx+3] > 128) {
				const r = data[idx], g = data[idx+1], b = data[idx+2];
				let best = palette[0], bd = Infinity;
				for (let k = 0; k < palette.length; k++) {
					const p = palette[k];
					const d = (p.r-r)*(p.r-r) + (p.g-g)*(p.g-g) + (p.b-b)*(p.b-b);
					if (d < bd) { bd = d; best = p; }
				}
				pts.push({ x: x/S, y: y/S, color: best.hex });
			}
		}
	}
	return pts;
})();

// Reference sheep image -> firework point outline (shape+colors from reference)
let sheepPoints = null;
(function loadSheepImage() {
	const img = new Image();
	const onSheepLoad = function() {
		const S = 320;
		const c = document.createElement('canvas');
		c.width = S; c.height = S;
		const ctx = c.getContext('2d');
		const scale = Math.min(S / img.width, S / img.height);
		const dw = img.width * scale, dh = img.height * scale;
		ctx.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
		let id;
		try { id = ctx.getImageData(0, 0, S, S); }
		catch (e) {
			if (!img._retried) { img._retried = true; img.crossOrigin = null; img.src = './sheep.jpg'; }
			return;
		}
		const d = id.data;
		const isBg = function(i) {
			if (d[i+3] < 10) return true;
			const r = d[i], g = d[i+1], b = d[i+2];
			return (r > 120 && g < 80 && b < 80) || (r < 60 && g < 60 && b < 60);
		};
		const seen = new Uint8Array(S * S);
		const stack = [];
		for (let x = 0; x < S; x++) { stack.push(x); stack.push((S-1)*S + x); }
		for (let y = 0; y < S; y++) { stack.push(y*S); stack.push(y*S + S-1); }
		while (stack.length) {
			const p = stack.pop();
			if (p < 0 || p >= S*S || seen[p]) continue;
			seen[p] = 1;
			const i = p * 4;
			if (!isBg(i)) continue;
			d[i+3] = 0;
			const x = p % S, y = (p / S) | 0;
			if (x > 0) stack.push(p-1);
			if (x < S-1) stack.push(p+1);
			if (y > 0) stack.push(p-S);
			if (y < S-1) stack.push(p+S);
		}
		ctx.putImageData(id, 0, 0);
		// Keep only the largest connected component (the sheep), drop bg islands/emblem
		const lab = new Int32Array(S * S).fill(-1);
		let bestLab = -1, bestSize = 0, curLab = 0;
		for (let start = 0; start < S * S; start++) {
			if (lab[start] !== -1 || d[start*4+3] === 0) continue;
			const q = [start]; lab[start] = curLab; let size = 0;
			while (q.length) {
				const p = q.pop(); size++;
				const x = p % S, y = (p / S) | 0;
				const nb = [p-1, p+1, p-S, p+S];
				const ok = [x > 0, x < S-1, y > 0, y < S-1];
				for (let k = 0; k < 4; k++) {
					const np = nb[k];
					if (ok[k] && lab[np] === -1 && d[np*4+3] > 0) { lab[np] = curLab; q.push(np); }
				}
			}
			if (size > bestSize) { bestSize = size; bestLab = curLab; }
			curLab++;
		}
		for (let p = 0; p < S * S; p++) {
			if (d[p*4+3] > 0 && lab[p] !== bestLab) d[p*4+3] = 0;
		}
		ctx.putImageData(id, 0, 0);
		// Sample the cleaned reference into firework points with palette-snapped colors
		const palette = COLOR_CODES.map(function(h) {
			return { hex: h, r: parseInt(h.slice(1,3),16), g: parseInt(h.slice(3,5),16), b: parseInt(h.slice(5,7),16) };
		});
		const pts = [];
		const step = 4;
		for (let y = 0; y < S; y += step) {
			for (let x = 0; x < S; x += step) {
				const i = (y*S + x)*4;
				if (d[i+3] > 128) {
					const r = d[i], g = d[i+1], b = d[i+2];
					let best = palette[0], bd = Infinity;
					for (let k = 0; k < palette.length; k++) {
						const p = palette[k];
						const dd = (p.r-r)*(p.r-r) + (p.g-g)*(p.g-g) + (p.b-b)*(p.b-b);
						if (dd < bd) { bd = dd; best = p; }
					}
					pts.push({ x: x/S, y: y/S, color: best.hex });
				}
			}
		}
		sheepPoints = pts;
	};
	loadWithFallback(img, ASSET_CDN + 'sheep.jpg', './sheep.jpg', 2000, onSheepLoad);
})();

function launchPointShape(points, options) {
	options = options || {};
	const pts = typeof points === 'function' ? points() : points;
	// Image may still be loading on slow mobile networks: retry until ready
	if (!pts || !pts.length) {
		options._tries = (options._tries || 0) + 1;
		if (options._tries > 25) return 1000;
		setTimeout(function() { launchPointShape(points, options); }, 400);
		return 4400;
	}
	const centerY = options.centerY || 0.42;
	const w = stageW;
	const h = stageH;
	const cx = w / 2;
	const cy = centerY * h;
	const launchDistance = h - cy;

	// Map shape points to screen (firework outline)
	const size = Math.min(w * (options.widthScale || 0.5), h * (options.heightScale || 0.72));
	const targets = pts.map(function(p) {
		return {
			x: cx + (p.x - 0.5) * size,
			y: cy + (p.y - 0.5) * size,
			color: p.color
		};
	});

	const comet = Star.add(cx, h, COLOR.White, Math.PI, 0.01, 5000);
	comet.heavy = true;
	comet.noGravity = true;
	comet.sparkFreq = 32 / quality;
	comet.sparkLife = 320;
	comet.sparkLifeVariation = 3;
	comet.flyTarget = { x: cx, y: cy };
	comet.flySpeed = launchDistance / 70;
	comet.burstOnArrive = true;
	soundManager.playSound('lift');

	comet.onDeath = function() {
		BurstFlash.add(cx, cy, 70);
		soundManager.playSound('burst', 0.7);
		const boomCount = 26;
		for (let b = 0; b < boomCount; b++) {
			const ang = (b / boomCount) * PI_2 + Math.random() * 0.3;
			const bs = Star.add(cx, cy, COLOR.White, ang,
				2.2 + Math.random() * 1.6, 700 + Math.random() * 500);
			bs.sparkFreq = 60;
			bs.sparkSpeed = 0.5;
			bs.sparkLife = 400;
			bs.sparkLifeVariation = 2;
			bs.sparkColor = COLOR.White;
			bs.sparkTimer = Math.random() * 60;
		}
		// Firework particles fly out to trace the shape.
		// Spawn in small batches across frames to avoid a single-frame lag spike.
		const spawn = function(t) {
			const dx = t.x - cx;
			const dy = t.y - cy;
			const dist = Math.sqrt(dx*dx + dy*dy) || 1;
			const star = Star.add(cx, cy, t.color, Math.atan2(dy, dx),
				0.01, 4000 + Math.random() * 400);
			star.noGravity = true;
			star.sparkFreq = 0;
			star.flyTarget = { x: t.x, y: t.y };
			star.flySpeed = dist / 22;
		};
		const BATCH = 350;
		for (let s = 0; s < targets.length; s += BATCH) {
			(function(batch, delay) {
				setTimeout(function() { batch.forEach(spawn); }, delay);
			})(targets.slice(s, s + BATCH), (s / BATCH) * 28);
		}
		soundManager.playSound('burstSmall');
	};
	return 4800;
}

// Load the 5 reference leaf images -> firework point outlines (full image incl. background)
const leafPoints = [null, null, null, null, null];
(function loadLeafImages() {
	const palette = COLOR_CODES.map(function(h) {
		return { hex: h, r: parseInt(h.slice(1,3),16), g: parseInt(h.slice(3,5),16), b: parseInt(h.slice(5,7),16) };
	});
	function extract(img, idx) {
		const S = 360;
		const c = document.createElement('canvas');
		c.width = S; c.height = S;
		const ctx = c.getContext('2d');
		const sc = Math.min(S / img.width, S / img.height);
		const dw = img.width * sc, dh = img.height * sc;
		ctx.drawImage(img, (S-dw)/2, (S-dh)/2, dw, dh);
		let id;
		try { id = ctx.getImageData(0,0,S,S); }
		catch (e) {
			// CDN response tainted the canvas: reload same-origin and retry once
			const im2 = new Image();
			im2.onload = function() { extract(im2, idx); };
			im2.src = './leaf' + (idx+1) + '.jpg';
			return;
		}
		const d = id.data;
		// Keep the ENTIRE image including background: sample every pixel, snap to palette
		const pts = [];
		const step = IS_MOBILE ? 5 : 4;   // 360px extraction, dense for faithful tracing
		for (let y = 0; y < S; y += step) {
			for (let x = 0; x < S; x += step) {
				const i = (y*S + x)*4;
				if (d[i+3] < 128) continue;
				const r = d[i], g = d[i+1], b = d[i+2];
				let best = palette[0], bd = Infinity;
				for (let k = 0; k < palette.length; k++) {
					const pp = palette[k];
					const dd = (pp.r-r)*(pp.r-r)+(pp.g-g)*(pp.g-g)+(pp.b-b)*(pp.b-b);
					if (dd < bd) { bd = dd; best = pp; }
				}
				pts.push({ x: x/S, y: y/S, color: best.hex });
			}
		}
		leafPoints[idx] = pts;
	}
	for (let n = 1; n <= 5; n++) {
		(function(idx) {
			const img = new Image();
			loadWithFallback(img, ASSET_CDN + 'leaf' + idx + '.jpg', './leaf' + idx + '.jpg', 2000, function() { extract(img, idx-1); });
		})(n);
	}
})();

// Shape sequences
function seqText2027() {
	return launchShape('2027', {
		fontSize: IS_DESKTOP ? 200 : 120,
		fontFamily: 'ui-rounded, "Yuanti SC", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", "Comic Sans MS", sans-serif',
		colorMode: 'gold',
		perChar: IS_DESKTOP ? 500 : 250,
		widthScale: 1.0,
		heightScale: 0.85,
		centerY: 0.42
	});
}

function seqLeaf1() { return launchPointShape(function(){return leafPoints[0];}, { centerY: 0.45, widthScale: 0.75, heightScale: 0.9 }); }
function seqLeaf2() { return launchPointShape(function(){return leafPoints[1];}, { centerY: 0.45, widthScale: 0.68, heightScale: 0.85 }); }
function seqLeaf3() { return launchPointShape(function(){return leafPoints[2];}, { centerY: 0.45, widthScale: 0.75, heightScale: 0.9 }); }
function seqLeaf4() { return launchPointShape(function(){return leafPoints[3];}, { centerY: 0.45, widthScale: 0.68, heightScale: 0.85 }); }
function seqLeaf5() { return launchPointShape(function(){return leafPoints[4];}, { centerY: 0.45, widthScale: 0.62, heightScale: 0.8 }); }

function seqSheep() {
	return launchPointShape(function(){return sheepPoints;}, { centerY: 0.42 });
}

function seqBlessing() {
	return launchShape('\u5347\u804C\u52A0\u85AA', {
		fontSize: IS_DESKTOP ? 140 : 85,
		fontFamily: 'ui-rounded, "YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", sans-serif',
		weight: 'bold',
		step: 4,
		colorMode: 'gold',
		perChar: IS_DESKTOP ? 500 : 250,
		widthScale: 1.0,
		heightScale: 0.7,
		centerY: 0.42
	});
}

function seqHappyNewYear() {
	return launchShape('\u65B0\u5E74\u5FEB\u4E50', {
		fontSize: IS_DESKTOP ? 140 : 85,
		fontFamily: 'ui-rounded, "YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", sans-serif',
		weight: 'bold',
		step: 4,
		colorMode: 'cycle',
		perChar: IS_DESKTOP ? 500 : 250,
		widthScale: 1.0,
		heightScale: 0.7,
		centerY: 0.42
	});
}

function seqGongXi() {
	return launchShape('\u606D\u559C\u53D1\u8D22', {
		fontSize: IS_DESKTOP ? 140 : 85,
		fontFamily: 'ui-rounded, "YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", sans-serif',
		weight: 'bold',
		step: 4,
		colorMode: 'gold',
		perChar: IS_DESKTOP ? 500 : 250,
		widthScale: 1.0,
		heightScale: 0.7,
		centerY: 0.42
	});
}

function seqWanShi() {
	return launchShape('\u4E07\u4E8B\u5982\u610F', {
		fontSize: IS_DESKTOP ? 140 : 85,
		fontFamily: 'ui-rounded, "YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", sans-serif',
		weight: 'bold',
		step: 4,
		colorMode: 'cycle',
		perChar: IS_DESKTOP ? 500 : 250,
		widthScale: 1.0,
		heightScale: 0.7,
		centerY: 0.42
	});
}

function seqShowcase() {
	var t = 0;
	t += launchShape('2027', { fontSize: IS_DESKTOP ? 200 : 120, fontFamily: 'ui-rounded, "Yuanti SC", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", "Comic Sans MS", sans-serif', colorMode: 'gold', perChar: IS_DESKTOP ? 500 : 250, widthScale: 1.0, heightScale: 0.85, centerY: 0.42 });
	t += launchPointShape(function(){return sheepPoints;}, { centerY: 0.42 });
	t += launchShape('\u5347\u804C\u52A0\u85AA', { fontSize: IS_DESKTOP ? 140 : 85, fontFamily: 'ui-rounded, "YouYuan", "Yuanti SC", "Hiragino Maru Gothic ProN", "Microsoft YaHei", sans-serif', weight: 'bold', step: 4, colorMode: 'gold', perChar: IS_DESKTOP ? 500 : 250, widthScale: 1.0, heightScale: 0.7, centerY: 0.42 });
	return t + 2000;
}

const sequences = [
	seqRandomShell,
	seqTwoRandom,
	seqTriple,
	seqPyramid,
	seqSmallBarrage
];


// Fixed opening: 2027 -> 新年快乐 -> 升职加薪 -> 羊, then always random (incl. leaf images)
const shapePlaylist = ['2027', 'xinnian', 'shengzhi', 'sheep'];
let playlistIdx = 0;
const finaleCount = 32;
let currentFinaleCount = 0;
function pureNormalSeq() {
	const pool = [seqRandomShell, seqTwoRandom, seqTriple, seqPyramid, seqSmallBarrage];
	return pool[Math.floor(Math.random() * pool.length)]();
}
// Each leaf appears exactly ONCE, shuffled among normal fireworks; after all used, pure random
let randomQueue = null;
function randomNormalSeq() {
	if (!randomQueue) {
		const items = [seqLeaf1, seqLeaf2, seqLeaf3, seqLeaf4, seqLeaf5,
			seqRandomShell, seqTwoRandom, seqTriple, seqPyramid, seqSmallBarrage, seqRandomShell];
		for (let i = items.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			const t = items[i]; items[i] = items[j]; items[j] = t;
		}
		randomQueue = items;
	}
	if (randomQueue.length) return randomQueue.pop()();
	return pureNormalSeq();
}
function startSequence() {
	if (finaleSelector()) {
		seqRandomFastShell();
		if (currentFinaleCount < finaleCount) {
			currentFinaleCount++;
			return 170;
		}
		else {
			currentFinaleCount = 0;
			return 6000;
		}
	}
	
	if (IS_HEADER) return randomNormalSeq();
	
	if (playlistIdx >= shapePlaylist.length) return randomNormalSeq();
	const item = shapePlaylist[playlistIdx];
	playlistIdx++;
	
	switch (item) {
		case '2027': return seqText2027();
		case 'xinnian': return seqHappyNewYear();
		case 'sheep': return seqSheep();
		case 'shengzhi': return seqBlessing();
		default: return randomNormalSeq();
	}
}


let activePointerCount = 0;
let isUpdatingSpeed = false;

function handlePointerStart(event) {
	activePointerCount++;
	const btnSize = 50;
	
	if (event.y < btnSize) {
		if (event.x < btnSize) {
			togglePause();
			return;
		}
		if (event.x > mainStage.width/2 - btnSize/2 && event.x < mainStage.width/2 + btnSize/2) {
			toggleSound();
			return;
		}
		if (event.x > mainStage.width - btnSize) {
			toggleMenu();
			return;
		}
	}
	
	if (!isRunning()) return;
	
	if (updateSpeedFromEvent(event)) {
		isUpdatingSpeed = true;
	}
	else if (event.onCanvas) {
		launchShellFromConfig(event);
	}
}

function handlePointerEnd(event) {
	activePointerCount--;
	isUpdatingSpeed = false;
}

function handlePointerMove(event) {
	if (!isRunning()) return;
	
	if (isUpdatingSpeed) {
		updateSpeedFromEvent(event);
	}
}

function handleKeydown(event) {
	// P
	if (event.keyCode === 80) {
		togglePause();
	}
	// O
	else if (event.keyCode === 79) {
		toggleMenu();
	}
	// Esc
	else if (event.keyCode === 27) {
		toggleMenu(false);
	}
}

mainStage.addEventListener('pointerstart', handlePointerStart);
mainStage.addEventListener('pointerend', handlePointerEnd);
mainStage.addEventListener('pointermove', handlePointerMove);
window.addEventListener('keydown', handleKeydown);


// Account for window resize and custom scale changes.
function handleResize() {
	const w = window.innerWidth;
	const h = window.innerHeight;
	// Try to adopt screen size, heeding maximum sizes specified
	const containerW = Math.min(w, MAX_WIDTH);
	// On small screens, use full device height
	const containerH = w <= 420 ? h : Math.min(h, MAX_HEIGHT);
	appNodes.stageContainer.style.width = containerW + 'px';
	appNodes.stageContainer.style.height = containerH + 'px';
	stages.forEach(stage => stage.resize(containerW, containerH));
	// Account for scale
	const scaleFactor = scaleFactorSelector();
	stageW = containerW / scaleFactor;
	stageH = containerH / scaleFactor;
}

// Compute initial dimensions
handleResize();

window.addEventListener('resize', handleResize);


// Dynamic globals
let currentFrame = 0;
let speedBarOpacity = 0;
let autoLaunchTime = 0;

function updateSpeedFromEvent(event) {
	if (isUpdatingSpeed || event.y >= mainStage.height - 44) {
		// On phones it's hard to hit the edge pixels in order to set speed at 0 or 1, so some padding is provided to make that easier.
		const edge = 16;
		const newSpeed = (event.x - edge) / (mainStage.width - edge * 2);
		simSpeed = Math.min(Math.max(newSpeed, 0), 1);
		// show speed bar after an update
		speedBarOpacity = 1;
		// If we updated the speed, return true
		return true;
	}
	// Return false if the speed wasn't updated
	return false;
}


// Extracted function to keep `update()` optimized
function updateGlobals(timeStep, lag) {
	currentFrame++;
	
	// Always try to fade out speed bar
	if (!isUpdatingSpeed) {
	speedBarOpacity -= lag / 30; // half a second
		if (speedBarOpacity < 0) {
			speedBarOpacity = 0;
		}
	}
	
	// auto launch shells
	if (store.state.config.autoLaunch) {
		autoLaunchTime -= timeStep;
		if (autoLaunchTime <= 0) {
			autoLaunchTime = startSequence() * 1.25;
		}
	}
}


function update(frameTime, lag) {
	if (!isRunning()) return;
	
	const width = stageW;
	const height = stageH;
	const timeStep = frameTime * simSpeed;
	const speed = simSpeed * lag;
	
	updateGlobals(timeStep, lag);
	
	const starDrag = 1 - (1 - Star.airDrag) * speed;
	const starDragHeavy = 1 - (1 - Star.airDragHeavy) * speed;
	const sparkDrag = 1 - (1 - Spark.airDrag) * speed;
	const gAcc = timeStep / 1000 * GRAVITY;
	COLOR_CODES_W_INVIS.forEach(color => {
		// Stars
		const stars = Star.active[color];
		for (let i=stars.length-1; i>=0; i=i-1) {
			const star = stars[i];
			// Only update each star once per frame. Since color can change, it's possible a star could update twice without this, leading to a "jump".
			if (star.updateFrame === currentFrame) {
				continue;
			}
			star.updateFrame = currentFrame;
			
			star.life -= timeStep;
			if (star.life <= 0) {
				if (star.onDeath) star.onDeath(star);
				stars.splice(i, 1);
				Star.returnInstance(star);
			} else {
				const burnRate = Math.pow(star.life / star.fullLife, 0.5);
				const burnRateInverse = 1 - burnRate;

				star.prevX = star.x;
				star.prevY = star.y;
				if (star.flyTarget) {
					// Explosion: fly outward from burst center to shape position, then freeze
					const dx = star.flyTarget.x - star.x;
					const dy = star.flyTarget.y - star.y;
					const dist = Math.sqrt(dx*dx + dy*dy);
					const step = star.flySpeed * speed;
					if (dist <= step || dist < 0.5) {
						star.x = star.flyTarget.x;
						star.y = star.flyTarget.y;
						star.speedX = 0;
						star.speedY = 0;
						star.flyTarget = null;
						if (star.burstOnArrive) star.life = 0;  // die next frame -> onDeath burst
					} else {
						star.x += dx / dist * step;
						star.y += dy / dist * step;
						star.speedX = dx / dist * star.flySpeed;
						star.speedY = dy / dist * star.flySpeed;
					}
				} else {
					star.x += star.speedX * speed;
					star.y += star.speedY * speed;
					// Apply air drag if star isn't "heavy". The heavy property is used for the shell comets.
					if (!star.heavy) {
						star.speedX *= starDrag;
						star.speedY *= starDrag;
					}
					else {
						star.speedX *= starDragHeavy;
						star.speedY *= starDragHeavy;
					}
					if (!star.noGravity) star.speedY += gAcc;
				}
				
				if (star.spinRadius) {
					star.spinAngle += star.spinSpeed * speed;
					star.x += Math.sin(star.spinAngle) * star.spinRadius * speed;
					star.y += Math.cos(star.spinAngle) * star.spinRadius * speed;
				}
				
				if (star.sparkFreq) {
					star.sparkTimer -= timeStep;
					while (star.sparkTimer < 0) {
						star.sparkTimer += star.sparkFreq * 0.75 + star.sparkFreq * burnRateInverse * 4;
						Spark.add(
							star.x,
							star.y,
							star.sparkColor,
							Math.random() * PI_2,
							Math.random() * star.sparkSpeed * burnRate,
							star.sparkLife * 0.8 + Math.random() * star.sparkLifeVariation * star.sparkLife
						);
					}
				}
				
				// Handle star transitions
				if (star.life < star.transitionTime) {
					if (star.secondColor && !star.colorChanged) {
						star.colorChanged = true;
						star.color = star.secondColor;
						stars.splice(i, 1);
						Star.active[star.secondColor].push(star);
						if (star.secondColor === INVISIBLE) {
							star.sparkFreq = 0;
						}
					}
					
					if (star.strobe) {
						// Strobes in the following pattern: on:off:off:on:off:off in increments of `strobeFreq` ms.
						star.visible = Math.floor(star.life / star.strobeFreq) % 3 === 0;
					}
				}
			}
		}
											
		// Sparks
		const sparks = Spark.active[color];
		for (let i=sparks.length-1; i>=0; i=i-1) {
			const spark = sparks[i];
			spark.life -= timeStep;
			if (spark.life <= 0) {
				sparks.splice(i, 1);
				Spark.returnInstance(spark);
			} else {
				spark.prevX = spark.x;
				spark.prevY = spark.y;
				spark.x += spark.speedX * speed;
				spark.y += spark.speedY * speed;
				spark.speedX *= sparkDrag;
				spark.speedY *= sparkDrag;
				spark.speedY += gAcc;
			}
		}
	});
	
	render(speed);
}

function render(speed) {
	const { dpr } = mainStage;
	const width = stageW;
	const height = stageH;
	const trailsCtx = trailsStage.ctx;
	const mainCtx = mainStage.ctx;
	
	if (skyLightingSelector() !== SKY_LIGHT_NONE) {
		colorSky(speed);
	}
	
	// Account for high DPI screens, and custom scale factor.
	const scaleFactor = scaleFactorSelector();
	trailsCtx.scale(dpr * scaleFactor, dpr * scaleFactor);
	mainCtx.scale(dpr * scaleFactor, dpr * scaleFactor);
	
	trailsCtx.globalCompositeOperation = 'source-over';
	trailsCtx.fillStyle = `rgba(0, 0, 0, ${store.state.config.longExposure ? 0.0025 : 0.175 * speed})`;
	trailsCtx.fillRect(0, 0, width, height);
	
	mainCtx.clearRect(0, 0, width, height);
	
	// Draw queued burst flashes
	// These must also be drawn using source-over due to Safari. Seems rendering the gradients using lighten draws large black boxes instead.
	// Thankfully, these burst flashes look pretty much the same either way.
	while (BurstFlash.active.length) {
		const bf = BurstFlash.active.pop();
		
		const burstGradient = trailsCtx.createRadialGradient(bf.x, bf.y, 0, bf.x, bf.y, bf.radius);
		burstGradient.addColorStop(0.024, 'rgba(255, 255, 255, 1)');
		burstGradient.addColorStop(0.125, 'rgba(255, 160, 20, 0.2)');
		burstGradient.addColorStop(0.32, 'rgba(255, 140, 20, 0.11)');
		burstGradient.addColorStop(1, 'rgba(255, 120, 20, 0)');
		trailsCtx.fillStyle = burstGradient;
		trailsCtx.fillRect(bf.x - bf.radius, bf.y - bf.radius, bf.radius * 2, bf.radius * 2);
		
		BurstFlash.returnInstance(bf);
	}
	
	// Remaining drawing on trails canvas will use 'lighten' blend mode
	trailsCtx.globalCompositeOperation = 'lighten';
	
	// Draw stars
	trailsCtx.lineWidth = IS_MOBILE ? 1.2 : Star.drawWidth;
	trailsCtx.lineCap = isLowQuality ? 'square' : 'round';
	mainCtx.lineWidth = 1;
	mainCtx.lineCap = 'round';   // round-ended dots = cuter
	const dr = IS_MOBILE ? 1.5 : 3;   // smaller shape dots on mobile (avoid thick blobs)
	COLOR_CODES.forEach(color => {
		const stars = Star.active[color];
		trailsCtx.strokeStyle = color;
		trailsCtx.beginPath();
		mainCtx.strokeStyle = '#fff';
		mainCtx.beginPath();
		let hasShape = false;
		stars.forEach(star => {
			if (!star.visible) return;
			if (star.noGravity) {
				// Shape particles: draw ONLY on main canvas (source-over, cleared each frame)
				// to avoid costly 'lighten' accumulation on trails (mobile perf)
				hasShape = true;
			} else {
				trailsCtx.moveTo(star.x, star.y);
				trailsCtx.lineTo(star.prevX, star.prevY);
				mainCtx.moveTo(star.x, star.y);
				mainCtx.lineTo(star.x - star.speedX * 1.6, star.y - star.speedY * 1.6);
			}
		});
		trailsCtx.stroke();
		mainCtx.stroke();
		// Shape particles on main canvas in their TRUE color
		if (hasShape) {
			mainCtx.strokeStyle = color;
			mainCtx.beginPath();
			stars.forEach(star => {
				if (star.visible && star.noGravity) {
					mainCtx.moveTo(star.x - dr, star.y);
					mainCtx.lineTo(star.x + dr, star.y);
					mainCtx.moveTo(star.x, star.y - dr);
					mainCtx.lineTo(star.x, star.y + dr);
				}
			});
			mainCtx.stroke();
		}
	});

	// Draw sparks
	trailsCtx.lineWidth = Spark.drawWidth;
	trailsCtx.lineCap = 'butt';
	COLOR_CODES.forEach(color => {
		const sparks = Spark.active[color];
		trailsCtx.strokeStyle = color;
		trailsCtx.beginPath();
		sparks.forEach(spark => {
			trailsCtx.moveTo(spark.x, spark.y);
			trailsCtx.lineTo(spark.prevX, spark.prevY);
		});
		trailsCtx.stroke();
	});
	
	
	// Render speed bar if visible
	if (speedBarOpacity) {
		const speedBarHeight = 6;
		mainCtx.globalAlpha = speedBarOpacity;
		mainCtx.fillStyle = COLOR.Blue;
		mainCtx.fillRect(0, height - speedBarHeight, width * simSpeed, speedBarHeight);
		mainCtx.globalAlpha = 1;
	}
	
	
	trailsCtx.setTransform(1, 0, 0, 1, 0, 0);
	mainCtx.setTransform(1, 0, 0, 1, 0, 0);
}


// Draw colored overlay based on combined brightness of stars (light up the sky!)
// Note: this is applied to the canvas container's background-color, so it's behind the particles
const currentSkyColor = { r: 0, g: 0, b: 0 };
const targetSkyColor = { r: 0, g: 0, b: 0 };
function colorSky(speed) {
	// The maximum r, g, or b value that will be used (255 would represent no maximum)
	const maxSkySaturation = skyLightingSelector() * 15;
	// How many stars are required in total to reach maximum sky brightness
	const maxStarCount = 500;
	let totalStarCount = 0;
	// Initialize sky as black
	targetSkyColor.r = 0;
	targetSkyColor.g = 0;
	targetSkyColor.b = 0;
	// Add each known color to sky, multiplied by particle count of that color. This will put RGB values wildly out of bounds, but we'll scale them back later.
	// Also add up total star count.
	COLOR_CODES.forEach(color => {
		const tuple = COLOR_TUPLES[color];
		const count =  Star.active[color].length;
		totalStarCount += count;
		targetSkyColor.r += tuple.r * count;
		targetSkyColor.g += tuple.g * count;
		targetSkyColor.b += tuple.b * count;
	});
	
	// Clamp intensity at 1.0, and map to a custom non-linear curve. This allows few stars to perceivably light up the sky, while more stars continue to increase the brightness but at a lesser rate. This is more inline with humans' non-linear brightness perception.
	const intensity = Math.pow(Math.min(1, totalStarCount / maxStarCount), 0.3);
	// Figure out which color component has the highest value, so we can scale them without affecting the ratios.
	// Prevent 0 from being used, so we don't divide by zero in the next step.
	const maxColorComponent = Math.max(1, targetSkyColor.r, targetSkyColor.g, targetSkyColor.b);
	// Scale all color components to a max of `maxSkySaturation`, and apply intensity.
	targetSkyColor.r = targetSkyColor.r / maxColorComponent * maxSkySaturation * intensity;
	targetSkyColor.g = targetSkyColor.g / maxColorComponent * maxSkySaturation * intensity;
	targetSkyColor.b = targetSkyColor.b / maxColorComponent * maxSkySaturation * intensity;
	
	// Animate changes to color to smooth out transitions.
	const colorChange = 10;
	currentSkyColor.r += (targetSkyColor.r - currentSkyColor.r) / colorChange * speed;
	currentSkyColor.g += (targetSkyColor.g - currentSkyColor.g) / colorChange * speed;
	currentSkyColor.b += (targetSkyColor.b - currentSkyColor.b) / colorChange * speed;
	
	appNodes.canvasContainer.style.backgroundColor = `rgb(${currentSkyColor.r | 0}, ${currentSkyColor.g | 0}, ${currentSkyColor.b | 0})`;
}

mainStage.addEventListener('ticker', update);


// Helper used to semi-randomly spread particles over an arc
// Values are flexible - `start` and `arcLength` can be negative, and `randomness` is simply a multiplier for random addition.
function createParticleArc(start, arcLength, count, randomness, particleFactory) {
	const angleDelta = arcLength / count;
	// Sometimes there is an extra particle at the end, too close to the start. Subtracting half the angleDelta ensures that is skipped.
	// Would be nice to fix this a better way.
	const end = start + arcLength - (angleDelta * 0.5);
	
	if (end > start) {
		// Optimization: `angle=angle+angleDelta` vs. angle+=angleDelta
		// V8 deoptimises with let compound assignment
		for (let angle=start; angle<end; angle=angle+angleDelta) {
			particleFactory(angle + Math.random() * angleDelta * randomness);
		}
	} else {
		for (let angle=start; angle>end; angle=angle+angleDelta) {
			particleFactory(angle + Math.random() * angleDelta * randomness);
		}
	}
}


/**
 * Helper used to create a spherical burst of particles.
 *
 * @param  {Number} count               The desired number of stars/particles. This value is a suggestion, and the
 *                                      created burst may have more particles. The current algorithm can't perfectly
 *                                      distribute a specific number of points evenly on a sphere's surface.
 * @param  {Function} particleFactory   Called once per star/particle generated. Passed two arguments:
 *                                        `angle`: The direction of the star/particle.
 *                                        `speed`: A multipler for the particle speed, from 0.0 to 1.0.
 * @param  {Number} startAngle=0        For segmented bursts, you can generate only a partial arc of particles. This
 *                                      allows setting the starting arc angle (radians).
 * @param  {Number} arcLength=TAU       The length of the arc (radians). Defaults to a full circle.
 *
 * @return {void}              Returns nothing; it's up to `particleFactory` to use the given data.
 */
function createBurst(count, particleFactory, startAngle=0, arcLength=PI_2) {
	// Assuming sphere with surface area of `count`, calculate various
	// properties of said sphere (unit is stars).
	// Radius
	const R = 0.5 * Math.sqrt(count/Math.PI);
	// Circumference
	const C = 2 * R * Math.PI;
	// Half Circumference
	const C_HALF = C / 2;
	
	// Make a series of rings, sizing them as if they were spaced evenly
	// along the curved surface of a sphere.
	for (let i=0; i<=C_HALF; i++) {
		const ringAngle = i / C_HALF * PI_HALF;
		const ringSize = Math.cos(ringAngle);
		const partsPerFullRing = C * ringSize;
		const partsPerArc = partsPerFullRing * (arcLength / PI_2);
		
		const angleInc = PI_2 / partsPerFullRing;
		const angleOffset = Math.random() * angleInc + startAngle;
		// Each particle needs a bit of randomness to improve appearance.
		const maxRandomAngleOffset = angleInc * 0.33;
		
		for (let i=0; i<partsPerArc; i++) {
			const randomAngleOffset = Math.random() * maxRandomAngleOffset;
			let angle = angleInc * i + angleOffset + randomAngleOffset;
			particleFactory(angle, ringSize);
		}
	}
}




// Various star effects.
// These are designed to be attached to a star's `onDeath` event.

// Crossette breaks star into four same-color pieces which branch in a cross-like shape.
function crossetteEffect(star) {
	const startAngle = Math.random() * PI_HALF;
	createParticleArc(startAngle, PI_2, 4, 0.5, (angle) => {
		Star.add(
			star.x,
			star.y,
			star.color,
			angle,
			Math.random() * 0.6 + 0.75,
			600
		);
	});
}

// Flower is like a mini shell
function floralEffect(star) {
	const count = 12 + 6 * quality;
	createBurst(count, (angle, speedMult) => {
		Star.add(
			star.x,
			star.y,
			star.color,
			angle,
			speedMult * 2.4,
			1000 + Math.random() * 300,
			star.speedX,
			star.speedY
		);
	});
	// Queue burst flash render
	BurstFlash.add(star.x, star.y, 46);
	soundManager.playSound('burstSmall');
}

// Floral burst with willow stars
function fallingLeavesEffect(star) {
	createBurst(7, (angle, speedMult) => {
		const newStar = Star.add(
			star.x,
			star.y,
			INVISIBLE,
			angle,
			speedMult * 2.4,
			2400 + Math.random() * 600,
			star.speedX,
			star.speedY
		);
		
		newStar.sparkColor = COLOR.Gold;
		newStar.sparkFreq = 144 / quality;
		newStar.sparkSpeed = 0.28;
		newStar.sparkLife = 750;
		newStar.sparkLifeVariation = 3.2;
	});
	// Queue burst flash render
	BurstFlash.add(star.x, star.y, 46);
	soundManager.playSound('burstSmall');
}

// Crackle pops into a small cloud of golden sparks.
function crackleEffect(star) {
	const count = isHighQuality ? 32 : 16;
	createParticleArc(0, PI_2, count, 1.8, (angle) => {
		Spark.add(
			star.x,
			star.y,
			COLOR.Gold,
			angle,
			// apply near cubic falloff to speed (places more particles towards outside)
			Math.pow(Math.random(), 0.45) * 2.4,
			300 + Math.random() * 200
		);
	});
}



/**
 * Shell can be constructed with options:
 *
 * spreadSize:      Size of the burst.
 * starCount: Number of stars to create. This is optional, and will be set to a reasonable quantity for size if omitted.
 * starLife:
 * starLifeVariation:
 * color:
 * glitterColor:
 * glitter: One of: 'light', 'medium', 'heavy', 'streamer', 'willow'
 * pistil:
 * pistilColor:
 * streamers:
 * crossette:
 * floral:
 * crackle:
 */
class Shell {
	constructor(options) {
		Object.assign(this, options);
		this.starLifeVariation = options.starLifeVariation || 0.125;
		this.color = options.color || randomColor();
		this.glitterColor = options.glitterColor || this.color;
				
		// Set default starCount if needed, will be based on shell size and scale exponentially, like a sphere's surface area.
		if (!this.starCount) {
			const density = options.starDensity || 1;
			const scaledSize = this.spreadSize / 54;
			this.starCount = Math.max(6, scaledSize * scaledSize * density);
		}
	}
	
	launch(position, launchHeight) {
		const width = stageW;
		const height = stageH;
		// Distance from sides of screen to keep shells.
		const hpad = 60;
		// Distance from top of screen to keep shell bursts.
		const vpad = 50;
		// Minimum burst height, as a percentage of stage height
		const minHeightPercent = 0.45;
		// Minimum burst height in px
		const minHeight = height - height * minHeightPercent;
		
		const launchX = position * (width - hpad * 2) + hpad;
		const launchY = height;
		const burstY = minHeight - (launchHeight * (minHeight - vpad));
		
		const launchDistance = launchY - burstY;
		// Using a custom power curve to approximate Vi needed to reach launchDistance under gravity and air drag.
		// Magic numbers came from testing.
		const launchVelocity = Math.pow(launchDistance * 0.04, 0.64);
		
		const comet = this.comet = Star.add(
			launchX,
			launchY,
			typeof this.color === 'string' && this.color !== 'random' ? this.color : COLOR.White,
			Math.PI,
			launchVelocity * (this.horsetail ? 1.2 : 1),
			// Hang time is derived linearly from Vi; exact number came from testing
			launchVelocity * (this.horsetail ? 100 : 400)
		);
		
		// making comet "heavy" limits air drag
		comet.heavy = true;
		// comet spark trail
		comet.spinRadius = MyMath.random(0.32, 0.85);
		comet.sparkFreq = 32 / quality;
		if (isHighQuality) comet.sparkFreq = 8;
		comet.sparkLife = 320;
		comet.sparkLifeVariation = 3;
		if (this.glitter === 'willow' || this.fallingLeaves) {
			comet.sparkFreq = 20 / quality;
			comet.sparkSpeed = 0.5;
			comet.sparkLife = 500;
		}
		if (this.color === INVISIBLE) {
			comet.sparkColor = COLOR.Gold;
		}
		
		// Randomly make comet "burn out" a bit early.
		// This is disabled for horsetail shells, due to their very short airtime.
		if (Math.random() > 0.4 && !this.horsetail) {
			comet.secondColor = INVISIBLE;
			comet.transitionTime = Math.pow(Math.random(), 1.5) * 700 + 500;
		}
		
		comet.onDeath = comet => this.burst(comet.x, comet.y);
		
		soundManager.playSound('lift');
	}
	
	burst(x, y) {
		// Set burst speed so overall burst grows to set size. This specific formula was derived from testing, and is affected by simulated air drag.
		const speed = this.spreadSize / 96;

		let color, onDeath, sparkFreq, sparkSpeed, sparkLife;
		let sparkLifeVariation = 0.25;
		// Some death effects, like crackle, play a sound, but should only be played once.
		let playedDeathSound = false;
		
		if (this.crossette) onDeath = (star) => {
			if (!playedDeathSound) {
				soundManager.playSound('crackleSmall');
				playedDeathSound = true;
			}
			crossetteEffect(star);
		}
		if (this.crackle) onDeath = (star) => {
			if (!playedDeathSound) {
				soundManager.playSound('crackle');
				playedDeathSound = true;
			}
			crackleEffect(star);
		}
		if (this.floral) onDeath = floralEffect;
		if (this.fallingLeaves) onDeath = fallingLeavesEffect;
		
		if (this.glitter === 'light') {
			sparkFreq = 400;
			sparkSpeed = 0.3;
			sparkLife = 300;
			sparkLifeVariation = 2;
		}
		else if (this.glitter === 'medium') {
			sparkFreq = 200;
			sparkSpeed = 0.44;
			sparkLife = 700;
			sparkLifeVariation = 2;
		}
		else if (this.glitter === 'heavy') {
			sparkFreq = 80;
			sparkSpeed = 0.8;
			sparkLife = 1400;
			sparkLifeVariation = 2;
		}
		else if (this.glitter === 'thick') {
			sparkFreq = 16;
			sparkSpeed = isHighQuality ? 1.65 : 1.5;
			sparkLife = 1400;
			sparkLifeVariation = 3;
		}
		else if (this.glitter === 'streamer') {
			sparkFreq = 32;
			sparkSpeed = 1.05;
			sparkLife = 620;
			sparkLifeVariation = 2;
		}
		else if (this.glitter === 'willow') {
			sparkFreq = 120;
			sparkSpeed = 0.34;
			sparkLife = 1400;
			sparkLifeVariation = 3.8;
		}
		
		// Apply quality to spark count
		sparkFreq = sparkFreq / quality;
		
		// Star factory for primary burst, pistils, and streamers.
		let firstStar = true;
		const starFactory = (angle, speedMult) => {
			// For non-horsetail shells, compute an initial vertical speed to add to star burst.
			// The magic number comes from testing what looks best. The ideal is that all shell
			// bursts appear visually centered for the majority of the star life (excl. willows etc.)
			const standardInitialSpeed = this.spreadSize / 1800;
			
			const star = Star.add(
				x,
				y,
				color || randomColor(),
				angle,
				speedMult * speed,
				// add minor variation to star life
				this.starLife + Math.random() * this.starLife * this.starLifeVariation,
				this.horsetail ? this.comet && this.comet.speedX : 0,
				this.horsetail ? this.comet && this.comet.speedY : -standardInitialSpeed
			);
	
			if (this.secondColor) {
				star.transitionTime = this.starLife * (Math.random() * 0.05 + 0.32);
				star.secondColor = this.secondColor;
			}

			if (this.strobe) {
				star.transitionTime = this.starLife * (Math.random() * 0.08 + 0.46);
				star.strobe = true;
				// How many milliseconds between switch of strobe state "tick". Note that the strobe pattern
				// is on:off:off, so this is the "on" duration, while the "off" duration is twice as long.
				star.strobeFreq = Math.random() * 20 + 40;
				if (this.strobeColor) {
					star.secondColor = this.strobeColor;
				}
			}
			
			star.onDeath = onDeath;

			if (this.glitter) {
				star.sparkFreq = sparkFreq;
				star.sparkSpeed = sparkSpeed;
				star.sparkLife = sparkLife;
				star.sparkLifeVariation = sparkLifeVariation;
				star.sparkColor = this.glitterColor;
				star.sparkTimer = Math.random() * star.sparkFreq;
			}
		};
		
		
		if (typeof this.color === 'string') {
			if (this.color === 'random') {
				color = null; // falsey value creates random color in starFactory
			} else {
				color = this.color;
			}
			
			// Rings have positional randomness, but are rotated randomly
			if (this.ring) {
				const ringStartAngle = Math.random() * Math.PI;
				const ringSquash = Math.pow(Math.random(), 2) * 0.85 + 0.15;;
				
				createParticleArc(0, PI_2, this.starCount, 0, angle => {
					// Create a ring, squashed horizontally
					const initSpeedX = Math.sin(angle) * speed * ringSquash;
					const initSpeedY = Math.cos(angle) * speed;
					// Rotate ring
					const newSpeed = MyMath.pointDist(0, 0, initSpeedX, initSpeedY);
					const newAngle = MyMath.pointAngle(0, 0, initSpeedX, initSpeedY) + ringStartAngle;
					const star = Star.add(
						x,
						y,
						color,
						newAngle,
						// apply near cubic falloff to speed (places more particles towards outside)
						newSpeed,//speed,
						// add minor variation to star life
						this.starLife + Math.random() * this.starLife * this.starLifeVariation
					);
					
					if (this.glitter) {
						star.sparkFreq = sparkFreq;
						star.sparkSpeed = sparkSpeed;
						star.sparkLife = sparkLife;
						star.sparkLifeVariation = sparkLifeVariation;
						star.sparkColor = this.glitterColor;
						star.sparkTimer = Math.random() * star.sparkFreq;
					}
				});
			}
			// Normal burst
			else {
				createBurst(this.starCount, starFactory);
			}
		}
		else if (Array.isArray(this.color)) {
			if (Math.random() < 0.5) {
				const start = Math.random() * Math.PI;
				const start2 = start + Math.PI;
				const arc = Math.PI;
				color = this.color[0];
				// Not creating a full arc automatically reduces star count.
				createBurst(this.starCount, starFactory, start, arc);
				color = this.color[1];
				createBurst(this.starCount, starFactory, start2, arc);
			} else {
				color = this.color[0];
				createBurst(this.starCount / 2, starFactory);
				color = this.color[1];
				createBurst(this.starCount / 2, starFactory);
			}
		}
		else {
			throw new Error('Invalid shell color. Expected string or array of strings, but got: ' + this.color);
		}
		
		if (this.pistil) {
			const innerShell = new Shell({
				spreadSize: this.spreadSize * 0.5,
				starLife: this.starLife * 0.6,
				starLifeVariation: this.starLifeVariation,
				starDensity: 1.4,
				color: this.pistilColor,
				glitter: 'light',
				glitterColor: this.pistilColor === COLOR.Gold ? COLOR.Gold : COLOR.White
			});
			innerShell.burst(x, y);
		}
		
		if (this.streamers) {
			const innerShell = new Shell({
				spreadSize: this.spreadSize * 0.9,
				starLife: this.starLife * 0.8,
				starLifeVariation: this.starLifeVariation,
				starCount: Math.floor(Math.max(6, this.spreadSize / 45)),
				color: COLOR.White,
				glitter: 'streamer'
			});
			innerShell.burst(x, y);
		}
		
		// Queue burst flash render
		BurstFlash.add(x, y, this.spreadSize / 4);

		// Play sound, but only for "original" shell, the one that was launched.
		// We don't want multiple sounds from pistil or streamer "sub-shells".
		// This can be detected by the presence of a comet.
		if (this.comet) {
			// Scale explosion sound based on current shell size and selected (max) shell size.
			// Shooting selected shell size will always sound the same no matter the selected size,
			// but when smaller shells are auto-fired, they will sound smaller. It doesn't sound great
			// when a value too small is given though, so instead of basing it on proportions, we just
			// look at the difference in size and map it to a range known to sound good.
			const maxDiff = 2;
			const sizeDifferenceFromMaxSize = Math.min(maxDiff, shellSizeSelector() - this.shellSize);
			const soundScale = (1 - sizeDifferenceFromMaxSize / maxDiff) * 0.3 + 0.7;
			soundManager.playSound('burst', soundScale);
		}
	}
}



const BurstFlash = {
	active: [],
	_pool: [],
	
	_new() {
		return {}
	},
	
	add(x, y, radius) {
		const instance = this._pool.pop() || this._new();
		
		instance.x = x;
		instance.y = y;
		instance.radius = radius;
		
		this.active.push(instance);
		return instance;
	},
	
	returnInstance(instance) {
		this._pool.push(instance);
	}
};



// Helper to generate objects for storing active particles.
// Particles are stored in arrays keyed by color (code, not name) for improved rendering performance.
function createParticleCollection() {
	const collection = {};
	COLOR_CODES_W_INVIS.forEach(color => {
		collection[color] = [];
	});
	return collection;
}


// Star properties (WIP)
// -----------------------
// transitionTime - how close to end of life that star transition happens

const Star = {
	// Visual properties
	drawWidth: 3,
	airDrag: 0.98,
	airDragHeavy: 0.992,
	
	// Star particles will be keyed by color
	active: createParticleCollection(),
	_pool: [],
	
	_new() {
		return {};
	},

	add(x, y, color, angle, speed, life, speedOffX, speedOffY) {
		const instance = this._pool.pop() || this._new();
		
		instance.visible = true;
		instance.heavy = false;
		instance.x = x;
		instance.y = y;
		instance.prevX = x;
		instance.prevY = y;
		instance.color = color;
		instance.speedX = Math.sin(angle) * speed + (speedOffX || 0);
		instance.speedY = Math.cos(angle) * speed + (speedOffY || 0);
		instance.life = life;
		instance.fullLife = life;
		instance.spinAngle = Math.random() * PI_2;
		instance.spinSpeed = 0.8;
		instance.spinRadius = 0;
		instance.sparkFreq = 0; // ms between spark emissions
		instance.sparkSpeed = 1;
		instance.sparkTimer = 0;
		instance.sparkColor = color;
		instance.sparkLife = 750;
		instance.sparkLifeVariation = 0.25;
		instance.strobe = false;
		
		this.active[color].push(instance);
		return instance;
	},

	// Public method for cleaning up and returning an instance back to the pool.
	returnInstance(instance) {
		// Call onDeath handler if available (and pass it current star instance)
		instance.onDeath && instance.onDeath(instance);
		// Clean up
		instance.onDeath = null;
		instance.secondColor = null;
		instance.transitionTime = 0;
		instance.colorChanged = false;
		// Add back to the pool.
		this._pool.push(instance);
	}
};


const Spark = {
	// Visual properties
	drawWidth: 0, // set in `configDidUpdate()`
	airDrag: 0.9,
	
	// Star particles will be keyed by color
	active: createParticleCollection(),
	_pool: [],
	
	_new() {
		return {};
	},

	add(x, y, color, angle, speed, life) {
		const instance = this._pool.pop() || this._new();
		
		instance.x = x;
		instance.y = y;
		instance.prevX = x;
		instance.prevY = y;
		instance.color = color;
		instance.speedX = Math.sin(angle) * speed;
		instance.speedY = Math.cos(angle) * speed;
		instance.life = life;
		
		this.active[color].push(instance);
		return instance;
	},

	// Public method for cleaning up and returning an instance back to the pool.
	returnInstance(instance) {
		// Add back to the pool.
		this._pool.push(instance);
	}
};



const soundManager = {
	baseURL: 'https://s3-us-west-2.amazonaws.com/s.cdpn.io/329180/',
	ctx: new (window.AudioContext || window.webkitAudioContext),
	sources: {
		lift: {
			volume: 1,
			playbackRateMin: 0.85,
			playbackRateMax: 0.95,
			fileNames: [
				'lift1.mp3',
				'lift2.mp3',
				'lift3.mp3'
			]
		},
		burst: {
			volume: 1,
			playbackRateMin: 0.8,
			playbackRateMax: 0.9,
			fileNames: [
				'burst1.mp3',
				'burst2.mp3'
			]
		},
		burstSmall: {
			volume: 0.25,
			playbackRateMin: 0.8,
			playbackRateMax: 1,
			fileNames: [
				'burst-sm-1.mp3',
				'burst-sm-2.mp3'
			]
		},
		crackle: {
			volume: 0.2,
			playbackRateMin: 1,
			playbackRateMax: 1,
			fileNames: ['crackle1.mp3']
		},
		crackleSmall: {
			volume: 0.3,
			playbackRateMin: 1,
			playbackRateMax: 1,
			fileNames: ['crackle-sm-1.mp3']
		}
	},

	preload() {
		const allFilePromises = [];

		function checkStatus(response) {
			if (response.status >= 200 && response.status < 300) {
				return response;
			}
			const customError = new Error(response.statusText);
			customError.response = response;
			throw customError;
		}

		const types = Object.keys(this.sources);
		types.forEach(type => {
			const source = this.sources[type];
			const { fileNames } = source;
			const filePromises = [];
			fileNames.forEach(fileName => {
				const fileURL = this.baseURL + fileName;
				// Promise will resolve with decoded audio buffer.
				const promise = fetch(fileURL)
					.then(checkStatus)
					.then(response => response.arrayBuffer())
					.then(data => new Promise(resolve => {
						this.ctx.decodeAudioData(data, resolve);
					}));

				filePromises.push(promise);
				allFilePromises.push(promise);
			});

			Promise.all(filePromises)
				.then(buffers => {
					source.buffers = buffers;
				});
		});

		return Promise.all(allFilePromises);
	},
	
	pauseAll() {
		this.ctx.suspend();
	},

	resumeAll() {
		// Play a sound with no volume for iOS. This 'unlocks' the audio context when the user first enables sound.
		this.playSound('lift', 0);
		// Chrome mobile requires interaction before starting audio context.
		// The sound toggle button is triggered on 'touchstart', which doesn't seem to count as a full
		// interaction to Chrome. I guess it needs a click? At any rate if the first thing the user does
		// is enable audio, it doesn't work. Using a setTimeout allows the first interaction to be registered.
		// Perhaps a better solution is to track whether the user has interacted, and if not but they try enabling
		// sound, show a tooltip that they should tap again to enable sound.
		setTimeout(() => {
			this.ctx.resume();
		}, 250);
	},
	
	// Private property used to throttle small burst sounds.
	_lastSmallBurstTime: 0,

	/**
	 * Play a sound of `type`. Will randomly pick a file associated with type, and play it at the specified volume
	 * and play speed, with a bit of random variance in play speed. This is all based on `sources` config.
	 *
	 * @param  {string} type - The type of sound to play.
	 * @param  {?number} scale=1 - Value between 0 and 1 (values outside range will be clamped). Scales less than one
	 *                             descrease volume and increase playback speed. This is because large explosions are
	 *                             louder, deeper, and reverberate longer than small explosions.
	 *                             Note that a scale of 0 will mute the sound.
	 */
	playSound(type, scale=1) {
		// Ensure `scale` is within valid range.
		scale = MyMath.clamp(scale, 0, 1);

		// Disallow starting new sounds if sound is disabled, app is running in slow motion, or paused.
		// Slow motion check has some wiggle room in case user doesn't finish dragging the speed bar
		// *all* the way back.
		if (!canPlaySoundSelector() || simSpeed < 0.95) {
			return;
		}
		
		// Throttle small bursts, since floral/falling leaves shells have a lot of them.
		if (type === 'burstSmall') {
			const now = Date.now();
			if (now - this._lastSmallBurstTime < 20) {
				return;
			}
			this._lastSmallBurstTime = now;
		}
		
		const source = this.sources[type];

		if (!source) {
			throw new Error(`Sound of type "${type}" doesn't exist.`);
		}
		
		const initialVolume = source.volume;
		const initialPlaybackRate = MyMath.random(
			source.playbackRateMin,
			source.playbackRateMax
		);
		
		// Volume descreases with scale.
		const scaledVolume = initialVolume * scale;
		// Playback rate increases with scale. For this, we map the scale of 0-1 to a scale of 2-1.
		// So at a scale of 1, sound plays normally, but as scale approaches 0 speed approaches double.
		const scaledPlaybackRate = initialPlaybackRate * (2 - scale);
		
		const gainNode = this.ctx.createGain();
		gainNode.gain.value = scaledVolume;

		const buffer = MyMath.randomChoice(source.buffers);
		const bufferSource = this.ctx.createBufferSource();
		bufferSource.playbackRate.value = scaledPlaybackRate;
		bufferSource.buffer = buffer;
		bufferSource.connect(gainNode);
		gainNode.connect(this.ctx.destination);
		bufferSource.start(0);
	}
};




// Kick things off.

function setLoadingStatus(status) {
	document.querySelector('.loading-init__status').textContent = status;
}

// CodePen profile header doesn't need audio, just initialize.
if (IS_HEADER) {
	init();
} else {
	// Allow status to render, then preload assets and start app.
	setLoadingStatus('Lighting Fuses');
	setTimeout(() => {
		soundManager.preload()
		.then(
			() => { init(); soundManager.resumeAll(); },
			reason => {
				// Codepen preview doesn't like to load the audio, so just init to fix the preview for now.
				init();
				soundManager.resumeAll();
				// setLoadingStatus('Error Loading Audio');
				return Promise.reject(reason);
			}
		);
	}, 0);
	// Attempt to unlock audio on full load so fireworks sound without any click
	window.addEventListener('load', () => soundManager.resumeAll());
	// Exposed for WeChat WeixinJSBridgeReady unlock
	window.__resumeFireworkAudio = function() { soundManager.resumeAll(); };
}
