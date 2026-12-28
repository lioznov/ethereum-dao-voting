// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

contract LabDAO {
    struct Poll {
        uint256 deadline;
        uint256 electorate;
        uint256 voted;
        uint256 totalWeight;
        uint256 castWeight;
        string[] options;
        uint256[] tally;
        address source;
        address recipient;
        uint256 amount;
        bool executed;
    }

    mapping(address => uint256) public weight;
    address[] public founders;
    uint256 public immutable totalWeight;
    uint256 public pollCount;
    mapping(uint256 => Poll) private polls;
    mapping(uint256 => mapping(address => uint256)) private snapshot;
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    event PollCreated(uint256 indexed id);
    event TransferProposed(uint256 indexed id, address indexed source, address indexed recipient, uint256 amount);
    event Voted(uint256 indexed id, address indexed voter, uint256 option, uint256 votes);
    event Transferred(uint256 indexed id, address indexed source, address indexed recipient, uint256 amount);

    constructor(address[] memory accounts, uint256[] memory weights) {
        require(accounts.length >= 2 && accounts.length == weights.length, "Invalid founders");
        uint256 sum;
        for (uint256 i; i < accounts.length; ++i) {
            require(accounts[i] != address(0) && weight[accounts[i]] == 0 && weights[i] > 0, "Invalid founder");
            weight[accounts[i]] = weights[i];
            founders.push(accounts[i]);
            sum += weights[i];
        }
        totalWeight = sum;
    }

    function createPoll(string[] calldata options, uint256 deadline) external returns (uint256 id) {
        require(options.length >= 2, "Need options");
        id = _create(deadline);
        for (uint256 i; i < options.length; ++i) {
            require(bytes(options[i]).length > 0, "Empty option");
            polls[id].options.push(options[i]);
            polls[id].tally.push(0);
        }
    }

    function proposeTransfer(address recipient, uint256 amount, uint256 deadline) external returns (uint256 id) {
        require(recipient != address(0) && weight[recipient] == 0, "Recipient already active or zero");
        require(amount > 0 && amount <= weight[msg.sender], "Invalid amount");
        id = _create(deadline);
        Poll storage poll = polls[id];
        emit TransferProposed(id, msg.sender, recipient, amount);
        poll.source = msg.sender;
        poll.recipient = recipient;
        poll.amount = amount;
        poll.options.push("Approve");
        poll.options.push("Reject");
        poll.tally.push(0);
        poll.tally.push(0);
    }

    function vote(uint256 id, uint256 option) external {
        Poll storage poll = _poll(id);
        uint256 votes = snapshot[id][msg.sender];
        require(!_closed(poll), "Poll closed");
        require(votes != 0 && !hasVoted[id][msg.sender], "Ineligible or already voted");
        require(option < poll.options.length, "Invalid option");
        hasVoted[id][msg.sender] = true;
        ++poll.voted;
        poll.castWeight += votes;
        poll.tally[option] += votes;
        emit Voted(id, msg.sender, option, votes);
    }

    function members() external view returns (address[] memory) {
        return founders;
    }

    function ballotInfo(uint256 id, address voter) external view returns (
        address source, address recipient, uint256 amount, bool executed, uint256 votingWeight
    ) {
        Poll storage poll = _poll(id);
        return (poll.source, poll.recipient, poll.amount, poll.executed, snapshot[id][voter]);
    }

    function results(uint256 id) external view returns (
        string[] memory options, uint256[] memory tally, uint256 castWeight,
        uint256 eligibleWeight, bool closed, uint256 deadline
    ) {
        Poll storage poll = _poll(id);
        return (poll.options, poll.tally, poll.castWeight, poll.totalWeight, _closed(poll), poll.deadline);
    }

    function executeTransfer(uint256 id) external {
        Poll storage poll = _poll(id);
        require(poll.source != address(0) && !poll.executed && _closed(poll), "Transfer unavailable");
        require(poll.tally[0] > poll.totalWeight / 2, "No strict majority");
        require(weight[poll.recipient] == 0 && weight[poll.source] >= poll.amount, "Stale proposal");

        poll.executed = true;
        weight[poll.source] -= poll.amount;
        if (weight[poll.source] == 0) {
            for (uint256 i; i < founders.length; ++i) {
                if (founders[i] == poll.source) {
                    founders[i] = founders[founders.length - 1];
                    founders.pop();
                    break;
                }
            }
        }
        founders.push(poll.recipient);
        weight[poll.recipient] = poll.amount;
        emit Transferred(id, poll.source, poll.recipient, poll.amount);
    }

    function _create(uint256 deadline) private returns (uint256 id) {
        require(weight[msg.sender] != 0 && deadline > block.timestamp, "Invalid proposer or deadline");
        id = ++pollCount;
        Poll storage poll = polls[id];
        poll.deadline = deadline;
        poll.electorate = founders.length;
        poll.totalWeight = totalWeight;
        for (uint256 i; i < founders.length; ++i) {
            address founder = founders[i];
            snapshot[id][founder] = weight[founder];
        }
        emit PollCreated(id);
    }

    function _poll(uint256 id) private view returns (Poll storage poll) {
        require(id > 0 && id <= pollCount, "Unknown poll");
        return polls[id];
    }

    function _closed(Poll storage poll) private view returns (bool) {
        return block.timestamp >= poll.deadline || poll.voted == poll.electorate;
    }
}
