// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Rock paper scissors with a hidden first move. No stakes, just a win count.
contract RockPaperScissors {
    enum Move { None, Rock, Paper, Scissors }
    enum State { None, Open, Joined, Done }

    struct Game {
        address host;
        address guest;
        bytes32 commitment;
        uint64 deadline;
        Move guestMove;
        State state;
    }

    uint256 public constant REVEAL_TIME = 1 days;

    uint256 public gameCount;
    mapping(uint256 => Game) public games;
    mapping(address => uint256) public wins;

    event Created(uint256 indexed id, address indexed host);
    event Joined(uint256 indexed id, address indexed guest, Move move);
    /// winner is address(0) for a draw or a cancelled game
    event Finished(uint256 indexed id, address indexed winner);

    error WrongState();
    error NotHost();
    error SelfPlay();
    error BadMove();
    error BadReveal();
    error TooEarly();
    error TooLate();

    function create(bytes32 commitment) external returns (uint256 id) {
        id = ++gameCount;
        games[id].host = msg.sender;
        games[id].commitment = commitment;
        games[id].state = State.Open;
        emit Created(id, msg.sender);
    }

    /// @notice The guest's move can be public: the host is already committed.
    function join(uint256 id, Move move) external {
        Game storage g = games[id];
        if (g.state != State.Open) revert WrongState();
        if (msg.sender == g.host) revert SelfPlay();
        if (move == Move.None) revert BadMove();
        g.guest = msg.sender;
        g.guestMove = move;
        g.deadline = uint64(block.timestamp + REVEAL_TIME);
        g.state = State.Joined;
        emit Joined(id, msg.sender, move);
    }

    function reveal(uint256 id, Move move, bytes32 salt) external {
        Game storage g = games[id];
        if (g.state != State.Joined) revert WrongState();
        if (msg.sender != g.host) revert NotHost();
        if (block.timestamp > g.deadline) revert TooLate();
        if (move == Move.None) revert BadMove();
        if (commitmentFor(g.host, move, salt) != g.commitment) revert BadReveal();

        // 0 = draw, 1 = host wins, 2 = guest wins
        uint256 result = (3 + uint256(move) - uint256(g.guestMove)) % 3;
        _finish(id, result == 0 ? address(0) : result == 1 ? g.host : g.guest);
    }

    /// @notice A host who sees they lost may go silent, so silence counts as a loss.
    function claimTimeout(uint256 id) external {
        Game storage g = games[id];
        if (g.state != State.Joined) revert WrongState();
        if (block.timestamp <= g.deadline) revert TooEarly();
        _finish(id, g.guest);
    }

    function cancel(uint256 id) external {
        Game storage g = games[id];
        if (g.state != State.Open) revert WrongState();
        if (msg.sender != g.host) revert NotHost();
        _finish(id, address(0));
    }

    /// @dev Compute this off-chain (see README): calling it through a public RPC shows that node your move.
    function commitmentFor(address host, Move move, bytes32 salt) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), host, move, salt));
    }

    function _finish(uint256 id, address winner) private {
        games[id].state = State.Done;
        if (winner != address(0)) ++wins[winner];
        emit Finished(id, winner);
    }
}
