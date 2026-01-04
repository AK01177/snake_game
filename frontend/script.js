// Configuration
const CONFIG = {
    CANVAS_SIZE: 600,
    GRID_SIZE: 20,
    GAME_DURATION: 60,
    INITIAL_SNAKE_LENGTH: 3,
    // API endpoint: Use environment variable, relative path, or fallback to localhost
    AI_ENDPOINT: (() => {
        // Check for environment variable (set via script tag or build process)
        if (window.API_ENDPOINT) return window.API_ENDPOINT;
        
        // For production: use relative path (works when frontend and backend are on same domain)
        if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
            return '/api/ai_move';
        }
        
        // Development: use localhost
        return 'http://127.0.0.1:5000/api/ai_move';
    })()
};

// Game States
const STATE = {
    MENU: 'menu',
    PLAYING: 'playing',
    PAUSED: 'paused',
    GAME_OVER: 'game_over'
};

// Directions
const DIR = {
    UP: 0,
    DOWN: 1,
    LEFT: 2,
    RIGHT: 3
};

const OPPOSITE = {
    [DIR.UP]: DIR.DOWN,
    [DIR.DOWN]: DIR.UP,
    [DIR.LEFT]: DIR.RIGHT,
    [DIR.RIGHT]: DIR.LEFT
};

// Game Variables
let gameState = STATE.MENU;
let gameMode = null;
let canvas, ctx;
let gameLoopId = null;
let lastMoveTime = 0;
let moveInterval = 150;
let timeLeft = CONFIG.GAME_DURATION;
let timerInterval = null;

// Players
let player1, player2;
let food1, food2;

// Map
let currentDifficulty = 'medium';
let currentMap = 'plain';
let staticObstacles = [];
let movingObstacles = [];
let wallPenetration = false;

// AI
let aiConnected = true;

// Initialize
document.addEventListener('DOMContentLoaded', init);

function init() {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    
    setupEventListeners();
    checkAIConnection();
    showMenu();
}

function setupEventListeners() {
    // Start buttons
    document.getElementById('start2PlayerBtn').addEventListener('click', () => startGame('2player'));
    document.getElementById('startAIBtn').addEventListener('click', () => startGame('ai'));
    
    // Settings
    document.getElementById('difficultySelect').addEventListener('change', (e) => {
        currentDifficulty = e.target.value;
    });
    
    document.getElementById('mapSelect').addEventListener('change', (e) => {
        currentMap = e.target.value;
        const obstacleUI = document.getElementById('obstacleCountSelection');
        if (currentMap === 'moving_obstacles') {
            obstacleUI.classList.remove('hidden');
        } else {
            obstacleUI.classList.add('hidden');
        }
    });
    
    // Controls
    document.getElementById('pauseBtn').addEventListener('click', togglePause);
    document.getElementById('backBtn').addEventListener('click', showMenu);
    document.getElementById('playAgainBtn').addEventListener('click', restartGame);
    document.getElementById('backToMenuBtn').addEventListener('click', showMenu);
    
    // Keyboard
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keydown', (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
            e.preventDefault();
        }
    });
}

function handleKeyDown(e) {
    if (gameState !== STATE.PLAYING) return;
    
    // Player 1 (Arrow keys)
    switch(e.code) {
        case 'ArrowUp':
            if (player1.direction !== DIR.DOWN) player1.nextDirection = DIR.UP;
            break;
        case 'ArrowDown':
            if (player1.direction !== DIR.UP) player1.nextDirection = DIR.DOWN;
            break;
        case 'ArrowLeft':
            if (player1.direction !== DIR.RIGHT) player1.nextDirection = DIR.LEFT;
            break;
        case 'ArrowRight':
            if (player1.direction !== DIR.LEFT) player1.nextDirection = DIR.RIGHT;
            break;
    }
    
    // Player 2 (WASD) - only in 2-player mode
    if (gameMode === '2player') {
        switch(e.code) {
            case 'KeyW':
                if (player2.direction !== DIR.DOWN) player2.nextDirection = DIR.UP;
                break;
            case 'KeyS':
                if (player2.direction !== DIR.UP) player2.nextDirection = DIR.DOWN;
                break;
            case 'KeyA':
                if (player2.direction !== DIR.RIGHT) player2.nextDirection = DIR.LEFT;
                break;
            case 'KeyD':
                if (player2.direction !== DIR.LEFT) player2.nextDirection = DIR.RIGHT;
                break;
        }
    }
    
    // Pause
    if (e.code === 'Space' || e.code === 'KeyP') {
        togglePause();
    }
    
    // Menu
    if (e.code === 'Escape') {
        showMenu();
    }
}

async function checkAIConnection() {
    try {
        const response = await fetch(CONFIG.AI_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                game_state: {
                    ai_head: [0, 0],
                    ai_body: [[0, 0]],
                    food: [1, 1],
                    player_body: [],
                    grid_size: 20,
                    current_direction: 0,
                    difficulty: 'medium',
                    static_obstacles: []
                }
            })
        });
        
        aiConnected = response.ok;
        updateAIStatus(aiConnected);
    } catch (error) {
        aiConnected = false;
        updateAIStatus(false);
    }
}

function updateAIStatus(connected) {
    const statusEl = document.getElementById('aiStatus');
    const indicatorEl = document.getElementById('connectionStatus');
    const textEl = document.getElementById('connectionText');
    
    if (connected) {
        statusEl.textContent = 'AI Ready';
        statusEl.style.background = '#4caf50';
        if (indicatorEl) indicatorEl.className = 'status-indicator';
        if (textEl) textEl.textContent = 'Connected';
    } else {
        statusEl.textContent = 'AI Offline';
        statusEl.style.background = '#f44336';
        if (indicatorEl) indicatorEl.className = 'status-indicator disconnected';
        if (textEl) textEl.textContent = 'AI Offline';
    }
}

function showMenu() {
    gameState = STATE.MENU;
    stopGame();
    
    document.getElementById('menuScreen').classList.remove('hidden');
    document.getElementById('gameScreen').classList.add('hidden');
    document.getElementById('loadingScreen').classList.add('hidden');
    
    timeLeft = CONFIG.GAME_DURATION;
}

function startGame(mode) {
    gameMode = mode;
    
    // Set move interval based on difficulty
    if (mode === 'ai') {
        moveInterval = currentDifficulty === 'hard' ? 100 : 
                      currentDifficulty === 'medium' ? 150 : 200;
    } else {
        moveInterval = 150;
    }
    
    document.getElementById('menuScreen').classList.add('hidden');
    document.getElementById('loadingScreen').classList.remove('hidden');
    
    // Update UI
    document.getElementById('currentGameMode').textContent = 
        mode === '2player' ? '2 Player Mode' : 'Player vs AI';
    document.getElementById('player2Name').textContent = 
        mode === '2player' ? 'Player 2' : 'AI Opponent';
    
    setTimeout(() => {
        initGame();
        startGameLoop();
        
        document.getElementById('loadingScreen').classList.add('hidden');
        document.getElementById('gameScreen').classList.remove('hidden');
        
        gameState = STATE.PLAYING;
    }, mode === 'ai' ? 1000 : 500);
}

function initGame() {
    const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    
    // Initialize Player 1
    player1 = {
        body: [
            { x: Math.floor(gridCount * 0.25), y: Math.floor(gridCount / 2) },
            { x: Math.floor(gridCount * 0.25) - 1, y: Math.floor(gridCount / 2) },
            { x: Math.floor(gridCount * 0.25) - 2, y: Math.floor(gridCount / 2) }
        ],
        direction: DIR.RIGHT,
        nextDirection: DIR.RIGHT,
        score: 0,
        color: '#00ff41'
    };
    
    // Initialize Player 2
    player2 = {
        body: [
            { x: Math.floor(gridCount * 0.75), y: Math.floor(gridCount / 2) },
            { x: Math.floor(gridCount * 0.75) + 1, y: Math.floor(gridCount / 2) },
            { x: Math.floor(gridCount * 0.75) + 2, y: Math.floor(gridCount / 2) }
        ],
        direction: DIR.LEFT,
        nextDirection: DIR.LEFT,
        score: 0,
        color: '#ff0080'
    };
    
    generateMap();
    generateFood();
    
    timeLeft = CONFIG.GAME_DURATION;
    updateUI();
}

function generateMap() {
    const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    staticObstacles = [];
    movingObstacles = [];
    
    const occupied = new Set();
    [...player1.body, ...player2.body].forEach(seg => {
        occupied.add(`${seg.x},${seg.y}`);
    });
    
    wallPenetration = currentMap === 'moving_obstacles';
    
    if (currentMap === 'few_obstacles') {
        generateStaticObstacles(gridCount, 5, 8, occupied);
    } else if (currentMap === 'many_obstacles') {
        generateStaticObstacles(gridCount, 15, 20, occupied);
    } else if (currentMap === 'moving_obstacles') {
        const count = parseInt(document.getElementById('obstacleCount').value) || 3;
        generateMovingObstacles(gridCount, count, occupied);
    }
}

function generateStaticObstacles(gridCount, min, max, occupied) {
    const count = Math.floor(Math.random() * (max - min + 1)) + min;
    let attempts = 0;
    
    while (staticObstacles.length < count && attempts < 500) {
        attempts++;
        const x = Math.floor(Math.random() * gridCount);
        const y = Math.floor(Math.random() * gridCount);
        const key = `${x},${y}`;
        
        if (!occupied.has(key)) {
            const dist1 = Math.abs(x - player1.body[0].x) + Math.abs(y - player1.body[0].y);
            const dist2 = Math.abs(x - player2.body[0].x) + Math.abs(y - player2.body[0].y);
            
            if (dist1 > 3 && dist2 > 3) {
                staticObstacles.push({ x, y });
                occupied.add(key);
            }
        }
    }
}

function generateMovingObstacles(gridCount, count, occupied) {
    for (let i = 0; i < count; i++) {
        let attempts = 0;
        let x, y;
        
        do {
            x = Math.floor(Math.random() * gridCount);
            y = Math.floor(Math.random() * gridCount);
            attempts++;
        } while (occupied.has(`${x},${y}`) && attempts < 100);
        
        if (attempts < 100) {
            movingObstacles.push({
                x, y,
                direction: Math.floor(Math.random() * 4),
                speed: Math.random() < 0.5 ? 1 : 2,
                moveCounter: 0
            });
            occupied.add(`${x},${y}`);
        }
    }
}

function updateMovingObstacles() {
    const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    
    movingObstacles.forEach(obs => {
        obs.moveCounter++;
        if (obs.moveCounter >= obs.speed) {
            obs.moveCounter = 0;
            
            let newX = obs.x;
            let newY = obs.y;
            
            switch (obs.direction) {
                case DIR.UP: newY--; break;
                case DIR.DOWN: newY++; break;
                case DIR.LEFT: newX--; break;
                case DIR.RIGHT: newX++; break;
            }
            
            newX = (newX + gridCount) % gridCount;
            newY = (newY + gridCount) % gridCount;
            
            if (Math.random() < 0.1) {
                obs.direction = Math.floor(Math.random() * 4);
            }
            
            obs.x = newX;
            obs.y = newY;
        }
    });
}

function generateFood() {
    const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    food1 = generateFoodPosition(gridCount, player1.color);
    food2 = generateFoodPosition(gridCount, player2.color);
}

function generateFoodPosition(gridCount, color) {
    let pos;
    let attempts = 0;
    
    do {
        pos = {
            x: Math.floor(Math.random() * gridCount),
            y: Math.floor(Math.random() * gridCount),
            color: color
        };
        attempts++;
    } while (attempts < 200 && (
        isPositionOccupied(pos) ||
        (food1 && pos.x === food1.x && pos.y === food1.y) ||
        (food2 && pos.x === food2.x && pos.y === food2.y)
    ));
    
    return pos;
}

function isPositionOccupied(pos) {
    if ([...player1.body, ...player2.body].some(seg => 
        seg.x === pos.x && seg.y === pos.y
    )) return true;
    
    if (staticObstacles.some(obs => obs.x === pos.x && obs.y === pos.y)) return true;
    if (movingObstacles.some(obs => obs.x === pos.x && obs.y === pos.y)) return true;
    
    return false;
}

function startGameLoop() {
    timerInterval = setInterval(() => {
        timeLeft--;
        updateTimer();
        if (timeLeft <= 0) endGame();
    }, 1000);
    
    lastMoveTime = performance.now();
    gameLoopId = requestAnimationFrame(gameLoop);
}

async function gameLoop(currentTime) {
    if (gameState !== STATE.PLAYING) return;
    
    if (currentTime - lastMoveTime >= moveInterval) {
        await updateGame();
        lastMoveTime = currentTime;
    }
    
    render();
    gameLoopId = requestAnimationFrame(gameLoop);
}

async function updateGame() {
    if (currentMap === 'moving_obstacles') {
        updateMovingObstacles();
    }
    
    // Get AI move
    if (gameMode === 'ai' && aiConnected) {
        try {
            const move = await getAIMove();
            if (move !== null && move !== OPPOSITE[player2.direction]) {
                player2.nextDirection = move;
            }
        } catch (error) {
            console.warn('AI move failed:', error);
        }
    }
    
    // Update directions
    player1.direction = player1.nextDirection;
    player2.direction = player2.nextDirection;
    
    // Move snakes
    moveSnake(player1);
    moveSnake(player2);
    
    // Check collisions
    checkCollisions();
    
    updateUI();
}

function moveSnake(snake) {
    const head = { ...snake.body[0] };
    const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
    
    // Calculate new position
    switch (snake.direction) {
        case DIR.UP: head.y--; break;
        case DIR.DOWN: head.y++; break;
        case DIR.LEFT: head.x--; break;
        case DIR.RIGHT: head.x++; break;
    }
    
    // Handle wrapping/walls
    if (wallPenetration) {
        head.x = (head.x + gridCount) % gridCount;
        head.y = (head.y + gridCount) % gridCount;
    } else {
        // Check wall collision
        if (head.x < 0 || head.x >= gridCount || head.y < 0 || head.y >= gridCount) {
            snake.score = Math.max(0, snake.score - 1);
            if (snake.body.length > 1) snake.body.pop();
            return;
        }
    }
    
    // Check obstacle collision (always applies penalty, regardless of wall penetration)
    const hitObstacle = staticObstacles.some(obs => obs.x === head.x && obs.y === head.y) ||
                       movingObstacles.some(obs => obs.x === head.x && obs.y === head.y);
    
    if (hitObstacle) {
        snake.score = Math.max(0, snake.score - 1);
        if (snake.body.length > 1) snake.body.pop();
        return;
    }
    
    // Add new head
    snake.body.unshift(head);
    
    // Check food
    let ateOwnFood = false;
    
    if (snake === player1) {
        if (head.x === food1.x && head.y === food1.y) {
            snake.score++;
            food1 = generateFoodPosition(gridCount, player1.color);
            ateOwnFood = true;
        } else if (head.x === food2.x && head.y === food2.y) {
            snake.score = Math.max(0, snake.score - 1);
            food2 = generateFoodPosition(gridCount, player2.color);
        }
    } else {
        if (head.x === food2.x && head.y === food2.y) {
            snake.score++;
            food2 = generateFoodPosition(gridCount, player2.color);
            ateOwnFood = true;
        } else if (head.x === food1.x && head.y === food1.y) {
            snake.score = Math.max(0, snake.score - 1);
            food1 = generateFoodPosition(gridCount, player1.color);
        }
    }
    
    // Remove tail if didn't eat own food
    if (!ateOwnFood) {
        snake.body.pop();
        
        // Additional shrink for eating opponent's food
        if ((snake === player1 && head.x === food2.x && head.y === food2.y) ||
            (snake === player2 && head.x === food1.x && head.y === food1.y)) {
            if (snake.body.length > 1) snake.body.pop();
        }
    }
}

function checkCollisions() {
    const p1Head = player1.body[0];
    const p2Head = player2.body[0];
    
    // Player 1 hits Player 2's body
    for (let i = 1; i < player2.body.length; i++) {
        if (p1Head.x === player2.body[i].x && p1Head.y === player2.body[i].y) {
            player1.score = Math.max(0, player1.score - 1);
            if (player1.body.length > 1) player1.body.pop();
            break;
        }
    }
    
    // Player 2 hits Player 1's body
    for (let i = 1; i < player1.body.length; i++) {
        if (p2Head.x === player1.body[i].x && p2Head.y === player1.body[i].y) {
            player2.score = Math.max(0, player2.score - 1);
            if (player2.body.length > 1) player2.body.pop();
            break;
        }
    }
}

async function getAIMove() {
    try {
        const gridCount = CONFIG.CANVAS_SIZE / CONFIG.GRID_SIZE;
        const aiHead = player2.body[0];
        
        const gameStateData = {
            ai_head: [aiHead.x, aiHead.y],
            ai_body: player2.body.map(seg => [seg.x, seg.y]),
            food: [food2.x, food2.y],
            player_body: player1.body.map(seg => [seg.x, seg.y]),
            grid_size: gridCount,
            current_direction: player2.direction,
            difficulty: currentDifficulty,
            static_obstacles: staticObstacles.map(obs => [obs.x, obs.y]),
            moving_obstacles: movingObstacles.map(obs => [obs.x, obs.y]),
            wall_penetration: wallPenetration
        };
        
        const response = await fetch(CONFIG.AI_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ game_state: gameStateData })
        });
        
        if (!response.ok) throw new Error('AI request failed');
        
        const data = await response.json();
        return data.move;
    } catch (error) {
        aiConnected = false;
        updateAIStatus(false);
        throw error;
    }
}

function render() {
    // Clear
    ctx.fillStyle = '#0a0a0f';
    ctx.fillRect(0, 0, CONFIG.CANVAS_SIZE, CONFIG.CANVAS_SIZE);
    
    // Draw grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let i = 0; i < CONFIG.CANVAS_SIZE; i += CONFIG.GRID_SIZE) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, CONFIG.CANVAS_SIZE);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(CONFIG.CANVAS_SIZE, i);
        ctx.stroke();
    }
    
    // Draw obstacles
    staticObstacles.forEach(obs => {
        const x = obs.x * CONFIG.GRID_SIZE;
        const y = obs.y * CONFIG.GRID_SIZE;
        ctx.fillStyle = '#444444';
        ctx.fillRect(x, y, CONFIG.GRID_SIZE, CONFIG.GRID_SIZE);
        ctx.strokeStyle = '#666666';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, CONFIG.GRID_SIZE, CONFIG.GRID_SIZE);
    });
    
    movingObstacles.forEach(obs => {
        const x = obs.x * CONFIG.GRID_SIZE;
        const y = obs.y * CONFIG.GRID_SIZE;
        const pulse = Math.sin(performance.now() / 300) * 0.2 + 0.8;
        ctx.fillStyle = `rgba(100, 50, 150, ${pulse})`;
        ctx.fillRect(x + 2, y + 2, CONFIG.GRID_SIZE - 4, CONFIG.GRID_SIZE - 4);
        ctx.strokeStyle = '#9966cc';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 2, y + 2, CONFIG.GRID_SIZE - 4, CONFIG.GRID_SIZE - 4);
    });
    
    // Draw food
    drawFood(food1);
    drawFood(food2);
    
    // Draw snakes
    drawSnake(player1);
    drawSnake(player2);
}

function drawSnake(snake) {
    snake.body.forEach((seg, i) => {
        const x = seg.x * CONFIG.GRID_SIZE;
        const y = seg.y * CONFIG.GRID_SIZE;
        
        if (i === 0) {
            ctx.shadowColor = snake.color;
            ctx.shadowBlur = 10;
            ctx.fillStyle = snake.color;
            ctx.fillRect(x + 2, y + 2, CONFIG.GRID_SIZE - 4, CONFIG.GRID_SIZE - 4);
            
            ctx.shadowBlur = 0;
            ctx.fillStyle = '#000';
            ctx.fillRect(x + 6, y + 5, 3, 3);
            ctx.fillRect(x + 11, y + 5, 3, 3);
        } else {
            const alpha = Math.max(0.3, 1 - (i * 0.05));
            ctx.shadowBlur = 5;
            ctx.fillStyle = snake.color + Math.floor(alpha * 255).toString(16).padStart(2, '0');
            ctx.fillRect(x + 3, y + 3, CONFIG.GRID_SIZE - 6, CONFIG.GRID_SIZE - 6);
        }
    });
    
    ctx.shadowBlur = 0;
}

function drawFood(food) {
    const x = food.x * CONFIG.GRID_SIZE;
    const y = food.y * CONFIG.GRID_SIZE;
    
    ctx.shadowColor = food.color;
    ctx.shadowBlur = 8 + Math.sin(performance.now() / 200) * 3;
    ctx.fillStyle = food.color;
    
    ctx.beginPath();
    ctx.arc(x + CONFIG.GRID_SIZE / 2, y + CONFIG.GRID_SIZE / 2, CONFIG.GRID_SIZE / 3, 0, 2 * Math.PI);
    ctx.fill();
    
    ctx.shadowBlur = 0;
}

function updateUI() {
    document.getElementById('player1Score').textContent = player1.score;
    document.getElementById('player2Score').textContent = player2.score;
    document.getElementById('player1Length').textContent = player1.body.length;
    document.getElementById('player2Length').textContent = player2.body.length;
}

function updateTimer() {
    const timer = document.getElementById('timer');
    timer.textContent = timeLeft;
    
    timer.classList.remove('warning', 'danger');
    if (timeLeft <= 10) timer.classList.add('danger');
    else if (timeLeft <= 20) timer.classList.add('warning');
}

function togglePause() {
    if (gameState === STATE.PLAYING) {
        gameState = STATE.PAUSED;
        document.getElementById('pauseBtn').textContent = 'Resume';
        showOverlay('Game Paused', 'Press Space to continue');
    } else if (gameState === STATE.PAUSED) {
        gameState = STATE.PLAYING;
        document.getElementById('pauseBtn').textContent = 'Pause';
        hideOverlay();
        gameLoopId = requestAnimationFrame(gameLoop);
    }
}

function endGame() {
    gameState = STATE.GAME_OVER;
    stopGame();
    
    let title, message;
    if (player1.score > player2.score) {
        title = 'Player 1 Wins!';
        message = `Final Score: ${player1.score} - ${player2.score}`;
    } else if (player2.score > player1.score) {
        const name = gameMode === 'ai' ? 'AI' : 'Player 2';
        title = `${name} Wins!`;
        message = `Final Score: ${player1.score} - ${player2.score}`;
    } else {
        title = "It's a Tie!";
        message = `Final Score: ${player1.score} - ${player2.score}`;
    }
    
    showOverlay(title, message);
}

function showOverlay(title, message) {
    document.getElementById('overlayTitle').textContent = title;
    document.getElementById('overlayMessage').textContent = message;
    document.getElementById('gameOverlay').classList.remove('hidden');
}

function hideOverlay() {
    document.getElementById('gameOverlay').classList.add('hidden');
}

function restartGame() {
    hideOverlay();
    startGame(gameMode);
}

function stopGame() {
    if (gameLoopId) {
        cancelAnimationFrame(gameLoopId);
        gameLoopId = null;
    }
    
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
    
    document.getElementById('pauseBtn').textContent = 'Pause';
}