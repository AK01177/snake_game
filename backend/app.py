from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import heapq
import logging
import os

app = Flask(__name__, static_folder='../frontend', static_url_path='')
CORS(app)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Direction constants
UP, DOWN, LEFT, RIGHT = 0, 1, 2, 3

OPPOSITE_DIRECTIONS = {
    UP: DOWN,
    DOWN: UP,
    LEFT: RIGHT,
    RIGHT: LEFT
}

DIRECTION_DELTAS = {
    UP: (0, -1),
    DOWN: (0, 1),
    LEFT: (-1, 0),
    RIGHT: (1, 0)
}


class PathFinder:
    """Dijkstra-based pathfinding for snake game with optional wrapping grid"""
    
    def __init__(self, grid_size, wall_penetration=True):
        self.grid_size = grid_size
        self.wall_penetration = wall_penetration
    
    def get_wrapped_position(self, x, y):
        """Handle grid wrapping if enabled, otherwise return as-is"""
        if self.wall_penetration:
            return x % self.grid_size, y % self.grid_size
        return x, y
    
    def is_valid_position(self, x, y):
        """Check if position is within bounds (when wall penetration is disabled)"""
        if self.wall_penetration:
            return True  # All positions valid with wrapping
        return 0 <= x < self.grid_size and 0 <= y < self.grid_size
    
    def get_neighbors(self, pos):
        """Get all 4 neighbors with optional wrapping"""
        x, y = pos
        neighbors = []
        for direction, (dx, dy) in DIRECTION_DELTAS.items():
            nx, ny = x + dx, y + dy
            if self.wall_penetration:
                nx, ny = self.get_wrapped_position(nx, ny)
                neighbors.append((direction, (nx, ny)))
            else:
                # Only add if within bounds
                if self.is_valid_position(nx, ny):
                    neighbors.append((direction, (nx, ny)))
        return neighbors
    
    def manhattan_distance(self, pos1, pos2):
        """Calculate Manhattan distance with optional wrapping"""
        x1, y1 = pos1
        x2, y2 = pos2
        if self.wall_penetration:
            dx = min(abs(x2 - x1), self.grid_size - abs(x2 - x1))
            dy = min(abs(y2 - y1), self.grid_size - abs(y2 - y1))
        else:
            dx = abs(x2 - x1)
            dy = abs(y2 - y1)
        return dx + dy
    
    def find_path(self, start, goal, obstacles):
        """Find shortest path using Dijkstra's algorithm"""
        if start == goal:
            return []
        
        obstacles = set(obstacles)
        if start in obstacles or goal in obstacles:
            return []
        
        # Priority queue: (distance, position)
        queue = [(0, start)]
        visited = set()
        parent = {}
        distances = {start: 0}
        
        while queue:
            dist, current = heapq.heappop(queue)
            
            if current in visited:
                continue
            
            visited.add(current)
            
            if current == goal:
                # Reconstruct path
                path = []
                node = goal
                while node != start:
                    path.append(node)
                    if node not in parent:
                        return []
                    node = parent[node]
                path.reverse()
                return path
            
            # Explore neighbors
            for direction, neighbor in self.get_neighbors(current):
                if neighbor in visited or neighbor in obstacles:
                    continue
                
                new_dist = dist + 1
                
                if neighbor not in distances or new_dist < distances[neighbor]:
                    distances[neighbor] = new_dist
                    parent[neighbor] = current
                    heapq.heappush(queue, (new_dist, neighbor))
        
        return []
    
    def get_direction_to_neighbor(self, current, next_pos):
        """Get direction from current position to neighbor"""
        for direction, (dx, dy) in DIRECTION_DELTAS.items():
            nx, ny = current[0] + dx, current[1] + dy
            if self.wall_penetration:
                nx, ny = self.get_wrapped_position(nx, ny)
            if (nx, ny) == next_pos and (self.wall_penetration or self.is_valid_position(nx, ny)):
                return direction
        return None


class SnakeAI:
    """AI controller with difficulty levels"""
    
    def __init__(self, difficulty='medium'):
        self.difficulty = difficulty
        self.pathfinder = None
    
    def get_move(self, game_state):
        """Main method to get AI move"""
        # Extract game state
        ai_head = tuple(game_state['ai_head'])
        ai_body = [tuple(seg) for seg in game_state['ai_body']]
        food = tuple(game_state['food'])
        player_body = [tuple(seg) for seg in game_state.get('player_body', [])]
        grid_size = game_state['grid_size']
        current_dir = game_state.get('current_direction', UP)
        static_obstacles = [tuple(obs) for obs in game_state.get('static_obstacles', [])]
        moving_obstacles = [tuple(obs) for obs in game_state.get('moving_obstacles', [])]
        wall_penetration = game_state.get('wall_penetration', True)
        
        # Initialize pathfinder with wall penetration setting
        if (self.pathfinder is None or 
            self.pathfinder.grid_size != grid_size or 
            self.pathfinder.wall_penetration != wall_penetration):
            self.pathfinder = PathFinder(grid_size, wall_penetration)
        
        # Build obstacles (all body segments except AI head)
        obstacles = set(ai_body[1:])
        obstacles.update(player_body)
        obstacles.update(static_obstacles)
        obstacles.update(moving_obstacles)
        
        # Apply difficulty-based player avoidance
        if player_body and self.difficulty in ['medium', 'hard']:
            player_head = player_body[0]
            distance = self.pathfinder.manhattan_distance(ai_head, player_head)
            
            # Add buffer zones around player
            if distance <= 3:
                obstacles.update(self._get_danger_zone(player_head, player_body, grid_size))
        
        # Try to find path to food
        path = self.pathfinder.find_path(ai_head, food, obstacles)
        
        if path:
            next_pos = path[0]
            direction = self.pathfinder.get_direction_to_neighbor(ai_head, next_pos)
            
            # Validate direction (don't reverse)
            if direction is not None and direction != OPPOSITE_DIRECTIONS.get(current_dir):
                # Apply difficulty randomness
                if self.difficulty == 'easy':
                    import random
                    if random.random() < 0.2:  # 20% chance of suboptimal move
                        alt_dir = self._get_safe_alternative(ai_head, obstacles, current_dir, grid_size)
                        if alt_dir is not None:
                            return alt_dir
                
                return direction
        
        # Fallback: find any safe direction
        safe_dir = self._get_safe_direction(ai_head, obstacles, current_dir, grid_size)
        return safe_dir if safe_dir is not None else current_dir
    
    def _get_danger_zone(self, player_head, player_body, grid_size):
        """Get positions to avoid around player"""
        danger_zone = set()
        px, py = player_head
        wall_penetration = self.pathfinder.wall_penetration if self.pathfinder else True
        
        # Add adjacent cells
        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            if wall_penetration:
                nx = (px + dx) % grid_size
                ny = (py + dy) % grid_size
            else:
                nx, ny = px + dx, py + dy
                if not (0 <= nx < grid_size and 0 <= ny < grid_size):
                    continue
            danger_zone.add((nx, ny))
        
        # For hard mode, predict player's next move
        if self.difficulty == 'hard' and len(player_body) > 1:
            prev = player_body[1]
            dx = player_head[0] - prev[0]
            dy = player_head[1] - prev[1]
            
            # Normalize for wrapping
            if wall_penetration:
                if abs(dx) > grid_size // 2:
                    dx = -dx // abs(dx) if dx != 0 else 0
                if abs(dy) > grid_size // 2:
                    dy = -dy // abs(dy) if dy != 0 else 0
                pred_x = (px + dx) % grid_size
                pred_y = (py + dy) % grid_size
            else:
                pred_x = px + dx
                pred_y = py + dy
                if not (0 <= pred_x < grid_size and 0 <= pred_y < grid_size):
                    return danger_zone
            
            danger_zone.add((pred_x, pred_y))
        
        return danger_zone
    
    def _get_safe_direction(self, pos, obstacles, current_dir, grid_size):
        """Find any safe direction to move"""
        wall_penetration = self.pathfinder.wall_penetration if self.pathfinder else True
        for direction in [UP, DOWN, LEFT, RIGHT]:
            # Don't reverse
            if direction == OPPOSITE_DIRECTIONS.get(current_dir):
                continue
            
            dx, dy = DIRECTION_DELTAS[direction]
            if wall_penetration:
                nx = (pos[0] + dx) % grid_size
                ny = (pos[1] + dy) % grid_size
            else:
                nx = pos[0] + dx
                ny = pos[1] + dy
                # Check bounds
                if not (0 <= nx < grid_size and 0 <= ny < grid_size):
                    continue
            
            if (nx, ny) not in obstacles:
                return direction
        
        return None
    
    def _get_safe_alternative(self, pos, obstacles, current_dir, grid_size):
        """Get alternative safe direction (for easy mode randomness)"""
        import random
        safe_dirs = []
        wall_penetration = self.pathfinder.wall_penetration if self.pathfinder else True
        
        for direction in [UP, DOWN, LEFT, RIGHT]:
            if direction == OPPOSITE_DIRECTIONS.get(current_dir):
                continue
            
            dx, dy = DIRECTION_DELTAS[direction]
            if wall_penetration:
                nx = (pos[0] + dx) % grid_size
                ny = (pos[1] + dy) % grid_size
            else:
                nx = pos[0] + dx
                ny = pos[1] + dy
                # Check bounds
                if not (0 <= nx < grid_size and 0 <= ny < grid_size):
                    continue
            
            if (nx, ny) not in obstacles:
                safe_dirs.append(direction)
        
        return random.choice(safe_dirs) if safe_dirs else None


# Global AI instance
ai_instances = {}


def get_ai_instance(difficulty):
    """Get or create AI instance for difficulty"""
    if difficulty not in ai_instances:
        ai_instances[difficulty] = SnakeAI(difficulty)
    return ai_instances[difficulty]


@app.route('/api/ai_move', methods=['POST'])
def ai_move():
    """Get AI move for current game state"""
    try:
        data = request.get_json()
        
        if not data or 'game_state' not in data:
            return jsonify({'error': 'Missing game_state in request'}), 400
        
        game_state = data['game_state']
        
        # Validate required fields
        required = ['ai_head', 'ai_body', 'food', 'grid_size']
        for field in required:
            if field not in game_state:
                return jsonify({'error': f'Missing required field: {field}'}), 400
        
        # Get difficulty
        difficulty = game_state.get('difficulty', 'medium')
        if difficulty not in ['easy', 'medium', 'hard']:
            difficulty = 'medium'
        
        # Get AI instance
        ai = get_ai_instance(difficulty)
        
        # Get move
        move = ai.get_move(game_state)
        
        # Ensure valid move
        if move not in [UP, DOWN, LEFT, RIGHT]:
            move = UP
        
        return jsonify({'move': move})
    
    except Exception as e:
        logger.error(f"Error in ai_move: {e}", exc_info=True)
        return jsonify({'error': 'Internal server error'}), 500


@app.route('/api/health', methods=['GET'])
def health():
    """Health check endpoint"""
    return jsonify({
        'status': 'healthy',
        'active_ai_instances': len(ai_instances),
        'version': '2.0.0'
    })


@app.route('/', methods=['GET'])
def index():
    """Serve frontend index.html"""
    try:
        return send_from_directory(app.static_folder, 'index.html')
    except:
        # Fallback if static files not found
        return jsonify({
            'name': 'Snake AI Server',
            'version': '2.0.0',
            'message': 'Frontend files not found. API is running.',
            'endpoints': {
                '/api/ai_move': 'POST - Get AI move',
                '/api/health': 'GET - Health check'
            }
        })

@app.route('/<path:path>')
def serve_static(path):
    """Serve static files from frontend directory"""
    try:
        return send_from_directory(app.static_folder, path)
    except:
        return jsonify({'error': 'File not found'}), 404

@app.route('/api', methods=['GET'])
def api_info():
    """API information"""
    return jsonify({
        'name': 'Snake AI Server',
        'version': '2.0.0',
        'endpoints': {
            '/api/ai_move': 'POST - Get AI move',
            '/api/health': 'GET - Health check'
        }
    })


@app.errorhandler(404)
def not_found(error):
    return jsonify({'error': 'Endpoint not found'}), 404


@app.errorhandler(500)
def internal_error(error):
    return jsonify({'error': 'Internal server error'}), 500


if __name__ == '__main__':
    logger.info("Starting Snake AI Server v2.0.0")
    port = int(os.environ.get('PORT', 5000))
    host = os.environ.get('HOST', '0.0.0.0')
    app.run(
        host=host,
        port=port,
        debug=False,
        threaded=True
    )